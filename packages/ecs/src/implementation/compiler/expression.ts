// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ConditionalExpression, Identifier, LogicalExpression, Node, ObjectExpression } from 'estree';
import { access } from './access.js';
import { observe, set } from './booleans.js';
import { call, commandName, commandValue } from './calls.js';
import { fail } from './failure.js';
import { choose, isStruct, orElse, presentTest, truth } from './fallback.js';
import { isBinary, isUnary, local, not, number, references, type Expression } from './ir.js';
import { memberKey, type Key } from './key.js';
import { moduleValue } from './module-value.js';
import type { Out } from './out.js';
import { scalar } from './scalar.js';
import { findLocal, rootScope, type Scope } from './scope.js';
import { fresh } from './unit.js';
import { hasFields } from './columns.js';
import { scalarValue, type Value } from './value.js';

const identifier = (node: Identifier, scope: Scope, out: Out): Value => {
    const local = findLocal(scope, node.name);
    if (local !== undefined) return local.value;
    const binding = scope.module.bindings.get(node.name);
    if (binding !== undefined) return moduleValue(node, node.name, binding, scope.module, scope, out);
    switch (node.name) {
        case "Math": return { kind: "math" };
        case "Infinity": return scalarValue(number(Infinity));
        case "NaN": return scalarValue(number(NaN));
        case "undefined": return scalarValue({ kind: "nullish", value: "undefined" });
        default: return fail(node, `${node.name} is not defined in the kernel`);
    }
};

/** `test ? a : b` over any matching shapes. Branches that emit statements become an `if`. */
const conditional = (node: ConditionalExpression, scope: Scope, out: Out): Value => {
    const unit = scope.unit;
    const test = truth(unit.expression(node.test, scope, out), node.test, scope);
    const consequentOut: Out = [];
    const alternateOut: Out = [];
    const consequent = unit.expression(node.consequent, scope, consequentOut);
    const alternate = unit.expression(node.alternate, scope, alternateOut);
    return choose(node, test, consequent, consequentOut, node.consequent, alternate, alternateOut, node.alternate, scope, out);
};

const missingValue: Value = scalarValue({ kind: "nullish", value: "undefined" });

/** `a && b`, `a || b`, `a ?? b`. A right side that emits statements runs only when needed. */
const logical = (node: LogicalExpression, scope: Scope, out: Out): Value => {
    const unit = scope.unit;
    if (node.operator === "??") return orElse(node, unit.expression(node.left, scope, out), "nullish", rightOut => unit.expression(node.right, scope, rightOut), scope, out);
    const value = unit.expression(node.left, scope, out);
    // A tuple or struct is true wherever it's there, so what else it may be is `undefined`, or `null` for a let given that.
    if (isStruct(value, scope)) {
        if (node.operator === "||") return orElse(node, value, "nullish", rightOut => unit.expression(node.right, scope, rightOut), scope, out);
        if (value.kind === "snapshot" && value.snapshot.assigned.length > 0) return fail(node, "test this against undefined rather than with &&, whose value a kernel can't tell where it's null");
        const taken: Out = [];
        const right = unit.expression(node.right, scope, taken);
        return choose(node, truth(value, node.left, scope), right, taken, node.right, missingValue, [], node.left, scope, out);
    }
    const left = scalar(value, node.left, scope);
    const rightOut: Out = [];
    const right = scalar(unit.expression(node.right, scope, rightOut), node.right, scope);
    if (rightOut.length === 0) return scalarValue({ kind: "logical", operator: node.operator, left, right });
    const name = fresh(unit, "t");
    const current = local(name);
    const condition = node.operator === "&&" ? current : not(current);
    out.push(set(unit, name, left, "let"), { kind: "if", test: condition, consequent: [...rightOut, set(unit, name, right, undefined)], alternate: [] });
    return scalarValue(current);
};

const literal = (node: Extract<Node, { type: "Literal" }>): Value => {
    if (typeof node.value === "number") return scalarValue(number(node.value));
    if (typeof node.value === "boolean") return scalarValue({ kind: "boolean", value: node.value });
    if (node.value === null) return scalarValue({ kind: "nullish", value: "null" });
    return fail(node, "only number, boolean and null literals are in the kernel subset");
};

const failComparison = (node: Node, operator: string): never =>
    fail(node, `${operator} tells whether two tuples or structs are one object, not whether their values are equal: compare their fields`);

/** Fails for a comparison of a component's value, or a local's, whose fields the body reads elsewhere, so it's a tuple or struct. */
export const checkComparisons = (scope: Scope): void => {
    const { unit } = scope;
    for (const { node, operator, values } of unit.compared) if (values.some(value => isStruct(value, scope) || hasFields(unit, value))) failComparison(node, operator);
};

/**
 * A key whose value more than one test or read takes, in a local: an index into a tuple, or one an array's check reads
 * again where it has reads and choices of its own, which nesting would otherwise copy.
 */
const heldKey = (object: Value, key: Key, node: Node, scope: Scope, out: Out): Key => {
    if (key.kind !== "value") return key;
    const isTuple = object.kind === "component" || object.kind === "snapshot";
    if (!isTuple && object.kind !== "array") return key;
    const index = scalar(key.value, node, scope);
    if (index.kind === "local" || index.kind === "number") return key;
    if (!isTuple && !references(index, item => item.kind === "arrayElement" || item.kind === "conditional" || item.kind === "logical")) return key;
    const held = fresh(scope.unit, "index");
    out.push(set(scope.unit, held, index, "const"));
    return { kind: "value", value: scalarValue(local(held)) };
};

/** Whether a member's object, or one its chain reads before it, is read with `?.`. */
const inOptionalChain = (node: Node): boolean => node.type === "MemberExpression" && (node.optional || inOptionalChain(node.object));

const isNullish = (value: Value): boolean => value.kind === "scalar" && value.expression.kind === "nullish";

/**
 * `value === undefined` and its variants, `== null` included, for a value that may be missing, by what tells it is:
 * for an optional component, whether the call's archetype lacks it. Null for anything else.
 */
const presenceTest = (operator: string, value: Value, other: Value, scope: Scope): Expression | null => {
    if (!["===", "!==", "==", "!="].includes(operator) || other.kind !== "scalar" || other.expression.kind !== "nullish") return null;
    const strict = operator === "===" || operator === "!==";
    if (other.expression.value === "null" && strict) return null;
    if (!isStruct(value, scope) && !["component", "snapshot", "rowRead", "arrayItem"].includes(value.kind)) return null;
    const test = presentTest(value, strict ? "undefined" : "nullish", scope);
    // A component's value is read all the same, so registering the kernel finds one that isn't numbers, which may be null.
    if (test === null && !isStruct(value, scope)) return null;
    const present: Expression = test ?? { kind: "boolean", value: true };
    return operator === "!==" || operator === "!=" ? present : present.kind === "boolean" ? { kind: "boolean", value: !present.value } : not(present);
};

/**
 * A struct keyed by components, `{ [position]: value }`, for a command to take: every key a component's identifier
 * bound at module scope, each value evaluated here, in source order.
 */
const keyed = (node: ObjectExpression, scope: Scope, out: Out): Value => {
    const fields: (readonly [string, Expression])[] = [];
    for (const property of node.properties) {
        if (property.type === "SpreadElement") return fail(property, "spread is not in the kernel subset");
        if (property.kind !== "init" || property.method || !property.computed) return fail(property, "a struct keyed by components keys every field by a component, like [position]");
        const name = commandName(property.key, scope);
        if (fields.some(([field]) => field === name)) return fail(property.key, `${name} is keyed twice`);
        fields.push([name, commandValue(name, property.value, scope, out)]);
    }
    return { kind: "keyed", fields };
};

/** Compiles an expression to a value, emitting any statements it needs into `out`. */
export const expression = (node: Node, scope: Scope, out: Out): Value => {
    switch (node.type) {
        case "Literal":
            return literal(node);
        case "Identifier":
            return identifier(node, scope, out);
        case "ArrayExpression":
            return {
                kind: "tuple", items: node.elements.map(element => element === null ? fail(node, "holes are not in the kernel subset")
                    : element.type === "SpreadElement" ? fail(element, "spread is not in the kernel subset")
                    : expression(element, scope, out)),
            };
        case "ObjectExpression":
            if (node.properties.some(property => property.type === "Property" && property.computed)) return keyed(node, scope, out);
            return {
                kind: "struct", fields: node.properties.map(property => {
                    if (property.type === "SpreadElement") return fail(property, "spread is not in the kernel subset");
                    if (property.kind !== "init" || property.method) return fail(property, "struct literals use plain field names");
                    const name = property.key.type === "Identifier" ? property.key.name
                        : property.key.type === "Literal" && typeof property.key.value === "string" ? property.key.value
                        : fail(property.key, "struct literals use plain field names");
                    const value = expression(property.value, scope, out);
                    return [name, value] satisfies readonly [string, Value];
                }),
            };
        case "UnaryExpression":
            if (!isUnary(node.operator)) return fail(node, `${node.operator} is not in the kernel subset`);
            {
                const operand = expression(node.argument, scope, out);
                return scalarValue({ kind: "unary", operator: node.operator, operand: node.operator === "!" ? truth(operand, node.argument, scope) : scalar(operand, node.argument, scope) });
            }
        case "BinaryExpression": {
            const operator = node.operator;
            if (!isBinary(operator) || node.left.type === "PrivateIdentifier") return fail(node, `${node.operator} is not in the kernel subset`);
            const leftValue = expression(node.left, scope, out);
            const rightValue = expression(node.right, scope, out);
            // An optional component tested for undefined is its archetype's presence, the same for every row of a call.
            const tested = presenceTest(operator, leftValue, rightValue, scope) ?? presenceTest(operator, rightValue, leftValue, scope);
            if (tested !== null) return scalarValue(tested);
            if (["===", "!==", "==", "!="].includes(operator) && (isStruct(leftValue, scope) || isStruct(rightValue, scope)) && !isNullish(leftValue) && !isNullish(rightValue)) {
                return failComparison(node, operator);
            }
            if (["===", "!==", "==", "!="].includes(operator)) scope.unit.compared.push({ node, operator, values: [leftValue, rightValue] });
            const left = scalar(leftValue, node.left, scope);
            const right = scalar(rightValue, node.right, scope);
            // Strict equality tells true from 1, so boolean reads are converted here.
            const strict = operator === "===" || operator === "!==";
            return scalarValue(strict
                ? { kind: "binary", operator, left: observe(scope.unit, left), right: observe(scope.unit, right) }
                : { kind: "binary", operator, left, right });
        }
        case "LogicalExpression":
            return logical(node, scope, out);
        case "ConditionalExpression":
            return conditional(node, scope, out);
        case "MemberExpression":
            if (node.object.type === "Super") return fail(node, "super is not in the kernel subset");
        {
            const object = expression(node.object, scope, out);
            // `undefined?.x` is undefined, and so is what follows it in its chain.
            if (isNullish(object) && inOptionalChain(node)) return scalarValue({ kind: "nullish", value: "undefined" });
            return access(object, heldKey(object, memberKey(node, scope, out), node, scope, out), node, scope, node.optional);
        }
        case "ChainExpression":
            return expression(node.expression, scope, out);
        case "CallExpression":
            return call(node, scope, out);
        case "AssignmentExpression": case "UpdateExpression":
            return fail(node, "assignments must be statements in a kernel");
        case "ArrowFunctionExpression": case "FunctionExpression":
            return fail(node, "functions can't be created in a kernel; define helpers at module scope");
        default:
            return fail(node, `${node.type} is not in the kernel subset`);
    }
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Identifier, Node, Pattern } from 'estree';
import { access } from './access.js';
import { set } from './booleans.js';
import { fail } from './failure.js';
import { local, number, type Expression } from './ir.js';
import { propertyKey, type Key } from './key.js';
import type { Out } from './out.js';
import { requirePresent, requireReadable } from './scalar.js';
import { isWhole, shapeOf } from './shapes.js';
import type { Scope } from './scope.js';
import { orElse, presentTest, shapeAs, sourceOf } from './fallback.js';
import { children, patternNames } from './estree.js';
import { createSnapshot, snapshotDeclaration, snapshotLeaf } from './snapshot.js';
import { fresh } from './unit.js';
import { describeValue, scalarValue, type Value } from './value.js';

/** How a local is bound. Parameters are mutable data, but may also alias non-data values like `row`. */
export type Binding = "const" | "let" | "parameter";

const isLiteral = (expression: Expression): boolean =>
    expression.kind === "number" || expression.kind === "boolean" || expression.kind === "nullish";

/** The value a new local holds: data is copied into fresh locals, so later writes elsewhere don't change it. */
export const declared = (node: Identifier, value: Value, binding: Binding, scope: Scope, out: Out): Value => {
    const keyword = binding === "const" ? "const" : "let";
    const unit = scope.unit;
    const copy = (expression: Expression): Expression => {
        if (binding === "const" && isLiteral(expression)) return expression;
        const target = fresh(unit, node.name);
        out.push(set(unit, target, expression, keyword));
        return local(target);
    };
    /** A snapshot of the value, with the leaves its shape names. */
    const held = (stable = false): Value => {
        const snapshot = createSnapshot(keyword, node.name, sourceOf(value, node, scope), stable);
        out.push(snapshotDeclaration(snapshot));
        if (value.kind !== "snapshot") shapeAs(snapshot, value, scope);
        return { kind: "snapshot", snapshot, path: [] };
    };
    switch (value.kind) {
        case "scalar":
            if (value.expression.kind === "nullish") return binding === "const" ? value : held();
            // One that may be missing keeps whether it is, which its number doesn't tell in WASM.
            return presentTest(value, "nullish", scope) === null ? { kind: "scalar", expression: copy(value.expression) } : held();
        case "dynamic": {
            const { expression } = value;
            const [only] = expression.kind === "resource" ? expression.path : [];
            if (expression.kind === "resource" && expression.path.length === 1 && typeof only === "number" && unit.readInPlace.has(expression.index)) {
                return { kind: "dynamic", expression: copy({ kind: "resourceElement", index: expression.index, element: number(only) }) };
            }
            const shape = shapeOf(unit, value);
            // One of a type the build reads is held by its leaves, which WASM has where it hasn't the value whole.
            if (binding !== "const" && isWhole(shape)) return held();
            // Resources and args don't change while a kernel runs, but for the elements it writes, so a const can alias them.
            const constant = expression.kind === "resource" || expression.kind === "args" || expression.kind === "shared";
            if (binding === "const" && constant) return value;
            const copied = copy(expression);
            if (copied.kind === "local" && isWhole(shape)) unit.localShapes.set(copied.local, shape);
            return { kind: "dynamic", expression: copied };
        }
        case "tuple": case "struct": {
            if (binding !== "const") return held();
            return value.kind === "tuple" ? { kind: "tuple", items: value.items.map(item => declared(node, item, binding, scope, out)) }
                : { kind: "struct", fields: value.fields.map(([name, field]) => [name, declared(node, field, binding, scope, out)]) };
        }
        case "component":
            requirePresent(value, node);
            if (value.up !== true) requireReadable(node, scope, value.component);
            return held(true);
        case "snapshot": return held(value.snapshot.keyword === "const" && value.snapshot.stable);
        // A struct of an array, or a member, held whole: each leaf the body uses read where it's bound, into a local.
        case "arrayItem": return held();
        // A row's values are read where they're used: a const reads them lazily, a let holds a copy.
        case "rowRead":
            return binding === "const" ? value : held();
        default:
            return binding === "let" ? fail(node, `a let can't hold ${describeValue(value)}; use const`) : value;
    }
};

const missingValue: Value = scalarValue({ kind: "nullish", value: "undefined" });

/** The element or field of a value a pattern binds; `undefined` for one a tuple or struct doesn't have, where the pattern gives a default. */
const memberOf = (value: Value, key: Key, pattern: Pattern, node: Node, scope: Scope): Value => {
    const absent = pattern.type === "AssignmentPattern" && key.kind === "static"
        && (value.kind === "tuple" ? value.items[Number(key.name)] === undefined : value.kind === "struct" && !value.fields.some(([name]) => name === key.name));
    return absent ? missingValue : access(value, key, node, scope, false);
};

/** Fails for a default reading a name its pattern or parameters bind after it, which JavaScript throws for. */
const requireBound = (node: Node, unbound: ReadonlySet<string>): void => {
    if (node.type === "Identifier" && unbound.has(node.name)) fail(node, `this default reads ${node.name} before it has its value`);
    const skipped = node.type === "MemberExpression" && !node.computed ? node.property : node.type === "Property" && !node.computed ? node.key : null;
    for (const child of children(node)) if (child !== skipped || (node.type === "Property" && node.shorthand)) requireBound(child, unbound);
};

/**
 * Binds a declaration or parameter pattern to a value. `unbound` holds the names it, and the parameters after it,
 * have yet to bind.
 */
export const bind = (pattern: Pattern, value: Value, binding: Binding, scope: Scope, out: Out, unbound: Set<string> = new Set(patternNames(pattern))): void => {
    switch (pattern.type) {
        case "Identifier":
            scope.locals.set(pattern.name, { value: declared(pattern, value, binding, scope, out), mutable: binding !== "const" });
            unbound.delete(pattern.name);
            return;
        case "AssignmentPattern":
            return bind(pattern.left, orElse(pattern, value, "undefined", fallbackOut => {
                requireBound(pattern.right, unbound);
                return scope.unit.expression(pattern.right, scope, fallbackOut);
            }, scope, out), binding, scope, out, unbound);
        case "ArrayPattern":
            pattern.elements.forEach((element, index) => {
                if (element === null) return;
                if (element.type === "RestElement") return fail(element, "rest elements are not in the kernel subset");
                bind(element, memberOf(value, { kind: "static", name: index }, element, element, scope), binding, scope, out, unbound);
            });
            return;
        case "ObjectPattern":
            for (const property of pattern.properties) {
                if (property.type === "RestElement") return fail(property, "rest elements are not in the kernel subset");
                bind(property.value, memberOf(value, propertyKey(property, scope, out), property.value, property, scope), binding, scope, out, unbound);
            }
            return;
        default:
            return failPattern(pattern);
    }
};

export const failPattern = (pattern: Node): never =>
    fail(pattern, pattern.type === "AssignmentPattern" ? "an assignment's pattern has no default values in a kernel; declare its names with const or let" : `${pattern.type} is not in the kernel subset`);

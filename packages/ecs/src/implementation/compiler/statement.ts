// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { DoWhileStatement, Expression, ForOfStatement, ForStatement, Node, WhileStatement } from 'estree';
import { assign, update } from './assign.js';
import { bind } from './bind.js';
import { set } from './booleans.js';
import { children } from './estree.js';
import { fail, failureOf } from './failure.js';
import { arrayIdentity, local, not, number, type ArraySource, type Expression as IrExpression } from './ir.js';
import type { Out } from './out.js';
import { scalar } from './scalar.js';
import { childScope, findLocal, proven, type Fact, type Scope } from './scope.js';
import { snapshotLeaf } from './snapshot.js';
import { fresh, label } from './unit.js';
import { scalarValue } from './value.js';

/** The label of the JS row loop; `next` continues it. */
export const rowLabel = "rows";

const expressionStatement = (node: Expression, scope: Scope, out: Out): void => {
    switch (node.type) {
        case "AssignmentExpression": return assign(node, scope, out);
        case "UpdateExpression": return update(node, scope, out);
        case "SequenceExpression": return node.expressions.forEach(item => expressionStatement(item, scope, out));
        default: scope.unit.expression(node, scope, out);
    }
};

/** Exits the loop's block when `node` is false. */
const test = (node: Expression, exit: number, scope: Scope, out: Out): void => {
    out.push({ kind: "branchIf", label: exit, test: not(scalar(scope.unit.expression(node, scope, out), node, scope)) });
};

/** Whether `node` assigns or declares `name` anywhere inside it. */
const assignsName = (node: Node, name: string): boolean => {
    if (node.type === "AssignmentExpression" && node.left.type === "Identifier" && node.left.name === name) return true;
    if (node.type === "UpdateExpression" && node.argument.type === "Identifier" && node.argument.name === name) return true;
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.id.name === name) return true;
    return children(node).some(child => assignsName(child, name));
};

/** The array of numbers `node` names, compiled where it's read, or null for anything else or what would emit statements. */
const arrayOfNode = (node: Node, scope: Scope): ArraySource | null => arrayValueOf(node, scope)?.array ?? null;

/** The array of structs or numbers `node` names, as `arrayOfNode` finds it, with whether it's of structs. */
const arrayValueOf = (node: Node, scope: Scope): { readonly array: ArraySource; readonly structs: boolean } | null => {
    try {
        const out: Out = [];
        const value = scope.unit.expression(node, scope, out);
        return value.kind === "array" && out.length === 0 ? { array: value.array, structs: value.structs } : null;
    } catch (error) {
        if (failureOf(error) !== undefined) return null;
        throw error;
    }
};

/** A whole number literal at least 0, or null. */
const wholeOf = (node: Node): number | null =>
    node.type === "Literal" && typeof node.value === "number" && Number.isInteger(node.value) && node.value >= 0 ? node.value : null;

/** `name` or `name + k`, k a whole number literal: its offset `k`, or null. */
const offsetOf = (node: Node, name: string): number | null => {
    if (node.type === "Identifier" && node.name === name) return 0;
    if (node.type === "BinaryExpression" && node.operator === "+" && node.left.type === "Identifier" && node.left.name === name) return wholeOf(node.right);
    return null;
};

/** What a test `name (+ k) < bound` (or `bound > name (+ k)`) bounds `name` by: an array's length, or another value. */
const boundOf = (test: Node, name: string): { readonly offset: number; readonly bound: Node } | null => {
    if (test.type !== "BinaryExpression") return null;
    const [low, high] = test.operator === "<" ? [test.left, test.right] : test.operator === ">" ? [test.right, test.left] : [null, null];
    if (low === null || high === null || low.type === "PrivateIdentifier") return null;
    const offset = offsetOf(low, name);
    return offset === null ? null : { offset, bound: high };
};

/** The array `.length` names, or null. */
const lengthOf = (node: Node, scope: Scope): ArraySource | null =>
    node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier" && node.property.name === "length" ? arrayOfNode(node.object, scope) : null;

/**
 * A `for` loop's counter: `let i = n` for a whole number `n`, stepped only by its update, `i++` or `i += k` for a
 * whole number `k` above 0, so it's an integer at least 0 in its test, body and update. Null for any other loop.
 */
const counterOf = (node: ForStatement, scope: Scope): number | null => {
    const { init, update: step } = node;
    if (init?.type !== "VariableDeclaration" || init.kind !== "let" || init.declarations.length !== 1) return null;
    const [declarator] = init.declarations;
    if (declarator?.id.type !== "Identifier" || declarator.init === null || declarator.init === undefined || wholeOf(declarator.init) === null) return null;
    const { name } = declarator.id;
    const stepped = step !== null && step !== undefined && ((step.type === "UpdateExpression" && step.operator === "++" && step.argument.type === "Identifier" && step.argument.name === name)
        || (step.type === "AssignmentExpression" && step.operator === "+=" && step.left.type === "Identifier" && step.left.name === name && (wholeOf(step.right) ?? 0) > 0));
    if (!stepped || assignsName(node.body, name) || (node.test !== null && node.test !== undefined && assignsName(node.test, name))) return null;
    const value = findLocal(scope, name)?.value;
    return value?.kind === "scalar" && value.expression.kind === "local" ? value.expression.local : null;
};

/** The facts a test proves of counters in scope, where it holds: each `i (+ k) < a.length`, of a conjunction too. */
const factsOf = (test: Node, scope: Scope): Fact[] => {
    if (test.type === "LogicalExpression" && test.operator === "&&") return [...factsOf(test.left, scope), ...factsOf(test.right, scope)];
    if (test.type !== "BinaryExpression" || (test.operator !== "<" && test.operator !== ">")) return [];
    const named = test.operator === "<" ? test.left : test.right;
    const name = named.type === "Identifier" ? named.name : named.type === "BinaryExpression" && named.left.type === "Identifier" ? named.left.name : null;
    if (name === null) return [];
    const value = findLocal(scope, name)?.value;
    const counter = value?.kind === "scalar" && value.expression.kind === "local" ? value.expression.local : null;
    if (counter === null || !proven(scope, counter, null)) return [];
    const found = boundOf(test, name);
    const array = found === null ? null : lengthOf(found.bound, scope);
    return found === null || array === null ? [] : [{ local: counter, array: arrayIdentity(array), high: found.offset }];
};

/**
 * The arrays a loop body indexes by its counter, `a[i]` or `a[i + j]`, each with the largest `j`, where `a` names one
 * outside the body.
 */
const indexedBy = (body: Node, name: string, scope: Scope): Map<string, { readonly array: ArraySource; high: number }> => {
    const found = new Map<string, { readonly array: ArraySource; high: number }>();
    const visit = (node: Node): void => {
        if (node.type === "MemberExpression" && node.computed) {
            const offset = offsetOf(node.property, name);
            const array = offset === null ? null : arrayOfNode(node.object, scope);
            if (array !== null && offset !== null) {
                const identity = arrayIdentity(array);
                const known = found.get(identity);
                if (known === undefined) found.set(identity, { array, high: offset });
                else known.high = Math.max(known.high, offset);
            }
        }
        children(node).forEach(visit);
    };
    visit(body);
    return found;
};

/** A value the same for the whole loop: a number literal, or a `const` holding a number. */
const invariant = (node: Node, scope: Scope): IrExpression | null => {
    if (node.type === "Literal" && typeof node.value === "number") return number(node.value);
    if (node.type !== "Identifier") return null;
    const found = findLocal(scope, node.name);
    if (found === undefined || found.mutable) return null;
    if (found.value.kind === "snapshot" && found.value.path.length === 0) return local(snapshotLeaf(scope.unit, found.value.snapshot, []));
    return found.value.kind === "scalar" ? found.value.expression : null;
};

/** A counter's step, `i = i + k`, as `(i + k) | 0`, which WASM keeps in an i32; any other statement as it is. */
const int32Step = (item: Out[number], counter: number): Out[number] => typeof item === "function" || item.kind !== "set" || item.local !== counter ? item
    : { ...item, value: { kind: "binary", operator: "|", left: item.value, right: number(0) } };

/**
 * `for (const x of a)` over an array of numbers: a loop over its indexes, each element read without a check, as every
 * index below its length is one of its indexes.
 */
const forOf = (node: ForOfStatement, array: ArraySource, structs: boolean, scope: Scope, out: Out): void => {
    const unit = scope.unit;
    const { left } = node;
    if (left.type !== "VariableDeclaration" || left.declarations.length !== 1 || (left.kind !== "const" && left.kind !== "let")) return fail(left, "for…of declares one const or let");
    const outer = childScope(scope);
    const index = fresh(unit, "k");
    out.push(set(unit, index, number(0), "let"));
    outer.facts.push({ local: index, array: arrayIdentity(array), high: 0 });
    const exit = label(unit);
    const repeat = label(unit);
    const next = label(unit);
    const body: Out = [];
    const inner = childScope(outer, { exit, next });
    const [declarator] = left.declarations;
    if (declarator === undefined) return fail(left, "for…of declares one const or let");
    bind(declarator.id, structs ? { kind: "arrayItem", array, element: local(index), checked: false, path: [] } : scalarValue({ kind: "arrayElement", array, element: local(index), checked: false, path: [] }), left.kind, inner, body);
    statement(node.body, inner, body);
    out.push({
        kind: "block", label: exit, body: [{
            kind: "loop", label: repeat,
            body: [
                { kind: "branchIf", label: exit, test: not({ kind: "binary", operator: "<", left: local(index), right: { kind: "arrayLength", array } }) },
                { kind: "block", label: next, body },
                set(unit, index, { kind: "binary", operator: "|", left: { kind: "binary", operator: "+", left: local(index), right: number(1) }, right: number(0) }, undefined),
                { kind: "branch", label: repeat },
            ],
        }],
    });
};

/**
 * Every loop compiles to `block exit { loop repeat { test; block next { body } update; branch repeat } }`, so a test
 * that emits statements is re-evaluated each iteration, `break` exits `exit`, and `continue` exits `next` and still
 * runs the update.
 */
const loop = (node: ForStatement | WhileStatement | DoWhileStatement, scope: Scope, out: Out): void => {
    const outer = childScope(scope);
    if (node.type === "ForStatement" && node.init) {
        if (node.init.type === "VariableDeclaration") statement(node.init, outer, out);
        else expressionStatement(node.init, outer, out);
    }
    const unit = scope.unit;
    /** The loop, compiled again for each set of facts its body may take as proven. */
    const emitLoop = (facts: readonly Fact[], target: Out): void => {
        const within = childScope(outer);
        const exit = label(unit);
        const repeat = label(unit);
        const next = label(unit);
        const head: Out = [];
        const tail: Out = [];
        if (node.type !== "DoWhileStatement" && node.test) test(node.test, exit, within, head);
        const body: Out = [];
        // What it proves holds in the body, not in the test, which ends the loop where it doesn't.
        const inBody = childScope(within, { exit, next });
        inBody.facts.push(...facts);
        statement(node.body, inBody, body);
        if (node.type === "ForStatement" && node.update) expressionStatement(node.update, within, tail);
        // A counter below an array's length, fewer than 2^31, steps as a 32-bit integer.
        const counted = facts.find(fact => fact.array !== null);
        if (counted !== undefined) for (let k = 0; k < tail.length; k++) tail[k] = int32Step(tail[k], counted.local);
        if (node.type === "DoWhileStatement") test(node.test, exit, within, tail);
        target.push({
            kind: "block", label: exit, body: [{
                kind: "loop", label: repeat,
                body: [...head, { kind: "block", label: next, body }, ...tail, { kind: "branch", label: repeat }],
            }],
        });
    };
    const counter = node.type === "ForStatement" ? counterOf(node, outer) : null;
    if (counter === null || node.type !== "ForStatement") return emitLoop([], out);
    // A counter is an integer at least 0 throughout the loop.
    outer.facts.push({ local: counter, array: null, high: 0 });
    const declarator = node.init?.type === "VariableDeclaration" ? node.init.declarations[0] : undefined;
    const name = declarator?.id.type === "Identifier" ? declarator.id.name : "";
    const bound = node.test === null || node.test === undefined ? null : boundOf(node.test, name);
    const array = bound === null ? null : lengthOf(bound.bound, outer);
    // `i (+ k) < a.length`: `a[i]` to `a[i + k]` are its elements in the body.
    if (bound !== null && array !== null) return emitLoop([{ local: counter, array: arrayIdentity(array), high: bound.offset }], out);
    // `i < n`, `n` the same for the whole loop: one check before it, that the body's `a[i + j]` stay within `a`, picks a
    // loop reading them unchecked, else the loop that checks each.
    const limit = bound === null || bound.offset !== 0 ? null : invariant(bound.bound, outer);
    const indexed = limit === null ? new Map() : indexedBy(node.body, name, outer);
    if (limit === null || indexed.size === 0) return emitLoop([], out);
    const checks = [...indexed.values()].map(({ array: source, high }): IrExpression => ({
        kind: "binary", operator: "<=",
        left: high === 0 ? limit : { kind: "binary", operator: "+", left: limit, right: number(high) },
        right: { kind: "arrayLength", array: source },
    }));
    const fast: Out = [];
    const slow: Out = [];
    emitLoop([...indexed.values()].map(({ array: source, high }) => ({ local: counter, array: arrayIdentity(source), high })), fast);
    emitLoop([], slow);
    out.push({ kind: "if", test: checks.reduce((all, check) => ({ kind: "logical", operator: "&&", left: all, right: check })), consequent: fast, alternate: slow });
};

/** Compiles a statement of the kernel subset. */
export const statement = (node: Node, scope: Scope, out: Out): void => {
    switch (node.type) {
        case "VariableDeclaration":
            if (node.kind !== "const" && node.kind !== "let") return fail(node, `use const or let, not ${node.kind}`);
            for (const declarator of node.declarations) {
                if (!declarator.init) return fail(declarator, "locals need an initializer");
                const value = scope.unit.expression(declarator.init, scope, out);
                bind(declarator.id, value, node.kind, scope, out);
            }
            return;
        case "ExpressionStatement":
            return expressionStatement(node.expression, scope, out);
        case "BlockStatement": {
            const inner = childScope(scope);
            for (const item of node.body) statement(item, inner, out);
            return;
        }
        case "IfStatement": {
            const condition = scalar(scope.unit.expression(node.test, scope, out), node.test, scope);
            const consequent: Out = [];
            const alternate: Out = [];
            const proving = childScope(scope);
            proving.facts.push(...factsOf(node.test, scope));
            statement(node.consequent, proving, consequent);
            if (node.alternate) statement(node.alternate, childScope(scope), alternate);
            out.push({ kind: "if", test: condition, consequent, alternate });
            return;
        }
        case "ForStatement": case "WhileStatement": case "DoWhileStatement":
            return loop(node, scope, out);
        case "ForOfStatement": {
            const found = arrayValueOf(node.right, scope);
            return found === null ? fail(node.right, "for…of goes over an array of structs or numbers in a kernel") : forOf(node, found.array, found.structs, scope, out);
        }
        case "BreakStatement": case "ContinueStatement":
            if (node.label) return fail(node, "labels are not in the kernel subset");
            if (scope.loop === undefined) return fail(node, `${node.type === "BreakStatement" ? "break" : "continue"} outside a loop`);
            out.push({ kind: "branch", label: node.type === "BreakStatement" ? scope.loop.exit : scope.loop.next });
            return;
        case "ReturnStatement":
            if (scope.helper) return fail(node, "a helper can only return at its end");
            if (node.argument) return fail(node, "a kernel returns nothing; return ends the current row");
            out.push({ kind: "next" });
            return;
        case "EmptyStatement":
            return;
        default:
            return fail(node, `${node.type} is not in the kernel subset`);
    }
};

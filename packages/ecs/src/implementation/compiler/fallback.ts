// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node } from 'estree';
import type { Path } from '../world/kernel.js';
import { access } from './access.js';
import { mergeBranches } from './branches.js';
import { presence } from './columns.js';
import { hasElement } from './elements.js';
import { leavesOf, mapLeaves, sameShape, snapshotData, type Data } from './data.js';
import { fail } from './failure.js';
import { local, type Expression, type Missing, type Statement } from './ir.js';
import { neverMissing } from './missing.js';
import type { Out } from './out.js';
import { scalar } from './scalar.js';
import { isWhole, pathsOf, shapeAt, shapeOf, unknown, type Shape } from './shapes.js';
import type { Scope } from './scope.js';
import { createSnapshot, mayLackWhole, snapshotDeclaration, snapshotLeaf, snapshotPresence, type Snapshot, type Source } from './snapshot.js';
import { scalarValue, type Value } from './value.js';

const undefinedExpression: Expression = { kind: "nullish", value: "undefined" };
const always: Expression = { kind: "boolean", value: true };
const nowhere: Node = { type: "EmptyStatement", start: 0, end: 0 };

/** Whether an expression is never missing, by itself: a local may be, as what it's assigned later isn't known yet. */
const surelyThere = (expression: Expression, missing: Missing, scope: Scope): boolean =>
    neverMissing(expression, missing, { valuesOf: () => undefined, optional: column => scope.unit.optionalColumns.has(column), leaves: false });

/** Whether a plain value is a resource's or a shared component's, which a call reads. */
export const isConstant = (value: Value): boolean => value.kind === "dynamic" && (value.expression.kind === "resource" || value.expression.kind === "shared");

/** Whether a plain value is a component a lookup requires, read without `?.` of what it found, which throws where that's nothing. */
const isFound = ({ expression }: Extract<Value, { readonly kind: "dynamic" }>, scope: Scope): boolean => {
    if (expression.kind !== "element" || expression.optional || expression.object.kind !== "local" || expression.index.kind !== "number") return false;
    const lookup = scope.unit.signature.lookups[scope.unit.found.get(expression.object.local) ?? -1];
    const name = lookup?.read[expression.index.value];
    return lookup !== undefined && name !== undefined && !lookup.optionalComponents.includes(name);
};

/** Whether a value isn't missing, or null for one that never is. */
export const presentTest = (value: Value, missing: Missing, scope: Scope): Expression | null => {
    const { unit } = scope;
    switch (value.kind) {
        case "component":
            if (value.up === true) return value.optional === true && unit.up !== null ? { kind: "defined", value: local(unit.up), missing: "nullish" } : null;
            return unit.signature.optional.has(value.component) ? presence(unit, value.component) : null;
        case "snapshot": return snapshotPresence(unit, value.snapshot, value.path, missing);
        case "rowRead": return { kind: "rowFound", row: value.row, lookup: value.lookup };
        case "arrayItem": return value.checked ? hasElement(value.array, value.element) : null;
        // A resource, a shared value or what a found entity must hold, of a type the build reads as numbers, is always there.
        case "dynamic": return (isConstant(value) || isFound(value, scope)) && shapeOf(unit, value).kind !== "unknown" ? null : { kind: "defined", value: value.expression, missing };
        case "scalar":
            if (value.expression.kind === "nullish") return value.expression.value === "null" && missing === "undefined" ? null : { kind: "boolean", value: false };
            return surelyThere(value.expression, missing, scope) ? null : { kind: "defined", value: value.expression, missing };
        // What a lookup finds, or `null`.
        case "found": case "indexed": case "indexRow": return missing === "undefined" ? null : { kind: "defined", value: scalar(value, nowhere, scope), missing };
        default: return null;
    }
};

/** Whether a value's shape is known only by the leaves the body reads of it. */
const isOpen = (value: Value): boolean => ["component", "snapshot", "rowRead", "arrayItem", "dynamic"].includes(value.kind);

/** A value known to be there: `up?.[world]` as `up[world]`. */
const there = (value: Value): Value => value.kind === "component" && value.optional === true ? { kind: "component", component: value.component, path: value.path, up: true } : value;

/** What a value has at `path`: `undefined` for a field it doesn't have, or of a value that is missing. */
const valueAt = (value: Value, path: Path, node: Node, scope: Scope): Value => {
    const [name, ...rest] = path;
    if (name === undefined) return value;
    switch (value.kind) {
        case "tuple": return valueAt((typeof name === "number" ? value.items[name] : undefined) ?? scalarValue(undefinedExpression), rest, node, scope);
        case "struct": return valueAt(value.fields.find(([field]) => field === name)?.[1] ?? scalarValue(undefinedExpression), rest, node, scope);
        case "scalar":
            if (value.expression.kind === "nullish") return scalarValue(undefinedExpression);
            return fail(node, `a kernel can't tell what [${path.join(", ")}] of this value is; choose between its fields rather than the values whole`);
        default:
            // What its type doesn't have there, another it's chosen with may.
            if (isOpen(value) && shapeAt(shapeOf(scope.unit, value), [name]) === null) return scalarValue(undefinedExpression);
            return valueAt(access(value, { kind: "static", name }, node, scope, false), rest, node, scope);
    }
};

/** The leaf of a value at `path`, `undefined` where the value may be missing and is, which reading into it would throw for. */
const leafAt = (value: Value, path: Path, node: Node, scope: Scope): Expression => {
    const at = there(valueAt(value, path, node, scope));
    if (at.kind === "tuple" || at.kind === "struct") return fail(node, "a kernel uses a tuple or struct by its fields, not whole as a number or boolean");
    const leaf = scalar(at, node, scope);
    const missing = value.kind === "rowRead" || (value.kind === "component" && value.optional === true) || (value.kind === "dynamic" && (path.length > 0 || value.expression.kind === "element")) ? presentTest(value, "nullish", scope) : null;
    return missing === null ? leaf : { kind: "conditional", test: missing, consequent: leaf, alternate: undefinedExpression };
};

/** A value as what a snapshot is given. */
export const sourceOf = (value: Value, node: Node, scope: Scope): Source => ({
    read: path => {
        if (path.length === 0 && isWhole(shapeOf(scope.unit, value))) return fail(node, "this gives a tuple or struct to a local the body reads as a number or boolean elsewhere: test it against undefined there, or use its fields");
        return leafAt(value, path, node, scope);
    },
    shape: path => shapeAt(shapeOf(scope.unit, value), path) ?? unknown,
    present: (path, missing) => {
        const present = presentTest(valueAt(value, path, node, scope), missing, scope);
        // Reading into what a lookup didn't find would throw.
        const whole = value.kind === "dynamic" && path.length > 0 && present !== null ? presentTest(value, "nullish", scope) : null;
        return whole === null ? present : { kind: "conditional", test: whole, consequent: present ?? always, alternate: { kind: "boolean", value: false } };
    },
});

/** The leaves a snapshot has under `path`, from there. */
const leavesUnder = (snapshot: Snapshot, path: Path): readonly Path[] => [...snapshot.leaves.values()].flatMap(leaf =>
    path.every((name, index) => leaf.path[index] === name) ? [leaf.path.slice(path.length)] : []);

/** Gives a snapshot the shape a value's tuples and structs name, its numbers as leaves from the start. */
export const shapeAs = (snapshot: Snapshot, value: Value, scope: Scope, prefix: Path = []): void => {
    switch (value.kind) {
        case "tuple": return value.items.forEach((item, index) => shapeAs(snapshot, item, scope, [...prefix, index]));
        case "struct": return value.fields.forEach(([name, field]) => shapeAs(snapshot, field, scope, [...prefix, name]));
        case "snapshot":
            for (const path of leavesUnder(value.snapshot, value.path)) if (path.length > 0) snapshotLeaf(scope.unit, snapshot, [...prefix, ...path]);
            break;
        case "scalar": if (value.expression.kind !== "nullish" || prefix.length > 0) snapshotLeaf(scope.unit, snapshot, prefix); break;
        default: break;
    }
    if (prefix.length > 0) snapshot.named.push(prefix);
};

/** Whether a value holds a tuple or struct that may be missing, which its leaves alone don't tell. */
export const mayLack = (value: Value, scope: Scope): boolean => {
    switch (value.kind) {
        case "tuple": return value.items.some(item => mayLack(item, scope));
        case "struct": return value.fields.some(([, field]) => mayLack(field, scope));
        case "snapshot": return mayLackWhole(value.snapshot, value.path);
        case "component": case "dynamic": case "rowRead": case "arrayItem": return isWhole(shapeOf(scope.unit, value)) && presentTest(value, "undefined", scope) !== null;
        default: return false;
    }
};

/** Records that a value's snapshots are merged by their leaves, as values that are there. */
const mergeWhole = (value: Value): void => {
    if (value.kind === "tuple") value.items.forEach(mergeWhole);
    else if (value.kind === "struct") value.fields.forEach(([, field]) => mergeWhole(field));
    else if (value.kind === "snapshot") value.snapshot.whole = true;
};

/** Fails where a snapshot merged as one that is there may be missing after all. */
export const requireWhole = (snapshot: Snapshot, node: Node): void => {
    if (snapshot.whole && mayLackWhole(snapshot, [])) fail(node, "this may give undefined to a value the body chooses whole elsewhere; give it a fallback with ??");
};

/** Whether a value is a tuple or struct, by its type or the leaves the body has read of it so far. */
export const isStruct = (value: Value, scope: Scope): boolean => isWhole(shapeOf(scope.unit, value)) || (value.kind === "snapshot" && leavesUnder(value.snapshot, value.path).some(path => path.length > 0));
const isMissing = (value: Value): boolean => value.kind === "scalar" && value.expression.kind === "nullish";

/** Whether a value is `up?.[key]`, which only what keeps whether it's missing takes. */
const isGuarded = (value: Value): boolean => value.kind === "component" && value.optional === true;

/** Whether choosing between two values must keep whether the result is missing, or its shape is known only later. */
const needsChoice = (a: Value, b: Value, scope: Scope): boolean => {
    if (mayLack(a, scope) || mayLack(b, scope) || isGuarded(a) || isGuarded(b)) return true;
    const [left, right] = [isStruct(a, scope), isStruct(b, scope)];
    if (left !== right) return left ? isOpen(b) || isMissing(b) : isOpen(a) || isMissing(a);
    // A component's leaves are read as the body reads them, rather than all of them for one.
    return left && [a, b].some(value => isOpen(value) && value.kind !== "snapshot");
};

/**
 * `test ? a : b`, each leaf the body reads of it a local, and whether it's missing another, set here. `kept` is what
 * `test` tells `a` isn't, for a fallback.
 */
const choice = (test: Expression, a: Value, aOut: Out, b: Value, bOut: Out, kept: Missing | null, node: Node, scope: Scope, out: Out): Value => {
    const [left, right] = [sourceOf(a, node, scope), sourceOf(b, node, scope)];
    const snapshot = createSnapshot("const", "either", {
        shape: path => [left.shape(path), right.shape(path)].find(shape => shape.kind !== "unknown") ?? unknown,
        read: path => ({ kind: "conditional", test, consequent: left.read(path), alternate: right.read(path) }),
        present: (path, missing) => {
            const [consequent, alternate] = [path.length === 0 && (kept === "nullish" || kept === missing) ? null : left.present(path, missing), right.present(path, missing)];
            return consequent === null && alternate === null ? null : { kind: "conditional", test, consequent: consequent ?? always, alternate: alternate ?? always };
        },
    });
    const declared = snapshotDeclaration(snapshot);
    if (aOut.length === 0 && bOut.length === 0) out.push(declared);
    else {
        // A branch's statements run only where it's taken, so each leaf is set in its branch.
        const branch = (taken: "consequent" | "alternate") => (): readonly Statement[] => declared().flatMap((item): Statement[] =>
            item.kind === "set" && item.value.kind === "conditional" ? [{ kind: "set", local: item.local, value: item.value[taken], declare: undefined }] : []);
        out.push(
            () => {
                const locals = declared().flatMap(item => item.kind === "set" ? [item.local] : []);
                return locals.length === 0 ? [] : [{ kind: "declare", locals }];
            },
            { kind: "if", test, consequent: [...aOut, branch("consequent")], alternate: [...bOut, branch("alternate")] },
        );
    }
    shapeAs(snapshot, a, scope);
    shapeAs(snapshot, b, scope);
    return { kind: "snapshot", snapshot, path: [] };
};

/** `test ? a : b` over values of one shape, or where either may be missing, of the shape the body reads of them. */
export const choose = (node: Node, test: Expression, a: Value, aOut: Out, aNode: Node, b: Value, bOut: Out, bNode: Node, scope: Scope, out: Out): Value => {
    if (needsChoice(a, b, scope)) return choice(test, a, aOut, b, bOut, null, node, scope, out);
    const [consequent, alternate] = [toData(a, aNode, scope), toData(b, bNode, scope)];
    // Those whose uses have shown different leaves so far take the leaves of both.
    if (isStruct(a, scope) && isStruct(b, scope) && (isOpen(a) || isOpen(b)) && !sameShape(consequent, alternate)) return choice(test, a, aOut, b, bOut, null, node, scope, out);
    mergeWhole(a);
    mergeWhole(b);
    return mergeBranches(node, test, consequent, aOut, alternate, bOut, scope, out);
};

/**
 * `value`, or where it's missing, what `fallback` compiles, evaluated only there: `value ?? fallback`, or a default of
 * `value`. A tuple or struct is chosen leaf by leaf, in the shape of whichever's is known.
 */
export const orElse = (node: Node, value: Value, missing: Missing, fallback: (out: Out) => Value, scope: Scope, out: Out): Value => {
    if (value.kind === "scalar" && value.expression.kind === "nullish") {
        return missing === "nullish" || value.expression.value === "undefined" ? fallback(out) : value;
    }
    const test = presentTest(value, missing, scope);
    if (test === null) return value;
    const otherOut: Out = [];
    const other = fallback(otherOut);
    const found = there(value);
    if (isGuarded(other) || isOpen(found) && (isOpen(other) || mayLack(other, scope) || isMissing(other))) return choice(test, found, [], other, otherOut, missing, node, scope, out);
    mergeWhole(other);
    const data = toData(other, node, scope);
    if (data.kind !== "leaf" && !isOpen(found)) return fail(node, "a value and what it falls back to must have the same shape");
    if (data.kind === "leaf" && otherOut.length === 0 && missing === "nullish" && ["dynamic", "scalar", "found"].includes(found.kind) && test.kind === "defined") {
        return scalarValue({ kind: "logical", operator: "??", left: scalar(found, node, scope), right: data.expression });
    }
    return mergeBranches(node, test, mapLeaves(data, (_, path) => leafAt(found, path, node, scope)), [], data, otherOut, scope, out);
};

/**
 * A value used whole as data: a tuple's or struct's leaves by its type, or by the leaves the body has read where the
 * build can't read its type, or none read, as a number, which registering the kernel checks it is.
 */
export const toData = (value: Value, node: Node, scope: Scope): Data => {
    switch (value.kind) {
        case "tuple": return { kind: "tuple", items: value.items.map(item => toData(item, node, scope)) };
        case "struct": return { kind: "struct", fields: value.fields.map(([name, field]) => [name, toData(field, node, scope)]) };
        default: {
            const shape = shapeOf(scope.unit, value);
            if (isWhole(shape)) return leavesAs(value, shape, node, scope);
            if (shape.kind === "leaf") return { kind: "leaf", expression: scalar(value, node, scope) };
            return value.kind === "snapshot" ? snapshotData(scope.unit, value.snapshot, value.path) : { kind: "leaf", expression: scalar(value, node, scope) };
        }
    }
};

/** A value's leaves as those of `shape`. */
const leavesAs = (value: Value, shape: Shape, node: Node, scope: Scope, path: Path = []): Data => {
    switch (shape.kind) {
        case "tuple": return { kind: "tuple", items: shape.items.map((item, index) => leavesAs(value, item, node, scope, [...path, index])) };
        case "struct": return { kind: "struct", fields: shape.fields.map(([name, field]) => [name, leavesAs(value, field, node, scope, [...path, name])]) };
        default: {
            const at = valueAt(value, path, node, scope);
            if (path.length > 0 && isMissing(at)) return fail(node, `the value has no [${path.join(", ")}], which what it's given to has`);
            return { kind: "leaf", expression: leafAt(value, path, node, scope) };
        }
    }
};

/** A value given whole to what is of `target`'s shape: its leaves there, so what else it has isn't kept, as in what holds it. */
export const dataFor = (value: Value, target: Shape, node: Node, scope: Scope): Data => {
    if (target.kind === "unknown") return toData(value, node, scope);
    if (value.kind === "tuple" || value.kind === "struct") {
        const data = toData(value, node, scope);
        // In the order written, where it has the target's leaves and no others.
        const paths = new Set(pathsOf(target).map(path => JSON.stringify(path)));
        const own = leavesOf(data);
        if (own.length === paths.size && own.every(leaf => paths.has(JSON.stringify(leaf.path)))) return data;
    }
    return leavesAs(value, target, node, scope);
};

/** Whether a value counts as true: a tuple or struct wherever it's there, and anything else as its number or boolean does. */
export const truth = (value: Value, node: Node, scope: Scope): Expression => isStruct(value, scope) ? presentTest(value, "nullish", scope) ?? always : scalar(value, node, scope);

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { AssignmentExpression, Expression as SourceExpression, Identifier, Node, Pattern, UpdateExpression } from 'estree';
import { access } from './access.js';
import { bind, declared, failPattern } from './bind.js';
import { helperBlock } from './calls.js';
import { childScope } from './scope.js';
import { set } from './booleans.js';
import { arrayComponentOf, changedColumns, fieldColumn, fieldRead } from './columns.js';
import { leavesOf, toData, type Data } from './data.js';
import { fail } from './failure.js';
import { arrayIdentity, isBinary, local, not, number, references, type ArraySource, type Expression } from './ir.js';
import { propertyKey } from './key.js';
import type { Out } from './out.js';
import { requireReadable } from './scalar.js';
import { findLocal, type Scope } from './scope.js';
import { assignSnapshot, snapshotLeaf, snapshotLocals, type Snapshot } from './snapshot.js';
import { requireWhole, shapeAs, sourceOf } from './fallback.js';
import { fresh, label } from './unit.js';
import { describeValue, scalarValue, type Value } from './value.js';

/** One scalar store. `component` is set for row writes, which stamp the changed column. */
type Target =
    | { readonly kind: "local"; readonly local: number }
    | { readonly kind: "column"; readonly column: number }
    | { readonly kind: "element"; readonly index: number; readonly element: Expression }
    /** An element of an array of numbers, written in place. */
    | { readonly kind: "array"; readonly array: ArraySource; readonly element: Expression; readonly checked: boolean; readonly path: readonly (number | string)[] }
    | { readonly kind: "lookup"; readonly local: number; readonly lookup: number; readonly read: number; readonly path: readonly (number | string)[] };
type ScalarStore = { readonly target: Target; readonly value: Expression; readonly component: string | undefined };
/** A whole value given to a `let` whose leaves its uses tell, `node` where it's assigned. */
type SnapshotStore = { readonly target: { readonly kind: "snapshot"; readonly snapshot: Snapshot; readonly node: Identifier }; readonly value: Value };
type Store = ScalarStore | SnapshotStore;
const isSnapshotStore = (store: Store): store is SnapshotStore => store.target.kind === "snapshot";

/** A component of what a lookup by entity found, `found[component]`: its local, lookup and read. */
type Found = { readonly local: number; readonly lookup: number; readonly read: number };

/** The component of a lookup's result `expression` indexes, or null for anything else. */
const foundOf = (expression: Expression, scope: Scope): Found | null => {
    if (expression.kind !== "element" || expression.optional || expression.object.kind !== "local" || expression.index.kind !== "number") return null;
    const lookup = scope.unit.found.get(expression.object.local);
    return lookup === undefined ? null : { local: expression.object.local, lookup, read: expression.index.value };
};

/** A lookup's component a body assigns: one its `write` lists, written whole. */
const writableFound = (node: Node, found: Found, scope: Scope): Found => {
    const lookup = scope.unit.signature.lookups[found.lookup];
    const name = lookup?.read[found.read];
    if (lookup === undefined || name === undefined || !lookup.write.includes(name)) return fail(node, `${name ?? "this"} is not in lookup.${lookup?.name ?? ""} write`);
    return found;
};

/** An element of a resource, at a runtime or literal index: a typed array's, which a kernel writes in place. */
const elementOf = (expression: Expression): { readonly index: number; readonly element: Expression } | null => {
    if (expression.kind === "resourceElement") return { index: expression.index, element: expression.element };
    const [only] = expression.kind === "resource" ? expression.path : [];
    return expression.kind === "resource" && expression.path.length === 1 && typeof only === "number" ? { index: expression.index, element: number(only) } : null;
};

const localTarget = (node: Node, expression: Expression, scope: Scope): Target => {
    if (expression.kind === "local") return { kind: "local", local: expression.local };
    if (expression.kind === "arrayElement") return { kind: "array", array: expression.array, element: expression.element, checked: expression.checked, path: expression.path };
    const element = elementOf(expression);
    if (element === null) return fail(node, "this can't be assigned in a kernel");
    scope.unit.resourceWrites.add(element.index);
    return { kind: "element", ...element };
};

const root = (node: Node): string | undefined =>
    node.type === "Identifier" ? node.name : node.type === "MemberExpression" ? root(node.object) : undefined;

const requireWritable = (node: Node, scope: Scope, component: string): void => {
    if (!scope.unit.signature.write.has(component)) fail(node, `${component} is not in components write`);
    scope.unit.used.write.add(component);
};

/** Resolves an assignment target to a value whose scalar leaves are assignable. */
const targetValue = (node: SourceExpression | Pattern, scope: Scope, out: Out): Value => {
    const value = scope.unit.expression(node, scope, out);
    if (value.kind === "component") {
        if (value.up === true) return fail(node, "up is read-only");
        requireWritable(node, scope, value.component);
        // Values are immutable: a write replaces the whole component value.
        if (value.path.length > 0) return fail(node, "component values are immutable; write the whole value");
        return value;
    }
    // A typed array resource's elements are written in place.
    if (value.kind === "dynamic" && elementOf(value.expression) !== null) return value;
    if (value.kind === "array") return fail(node, "a kernel writes an array of numbers' elements in place, keeping its length; run the system as written to give it a whole new value");
    // So are an array of numbers' and of structs', where the body writes it: a row's, stamped changed once a row.
    const written = value.kind === "arrayItem" ? value.array : value.kind === "scalar" && value.expression.kind === "arrayElement" ? value.expression.array : null;
    if (written !== null) {
        const array = written;
        const component = array.kind === "column" ? arrayComponentOf(scope.unit, array.column) : undefined;
        if (component !== undefined) {
            requireWritable(node, scope, component);
            scope.unit.arrayWrites.add(component);
        }
        else if (array.kind === "resource") scope.unit.resourceWrites.add(array.index);
        return value;
    }
    if (value.kind === "dynamic") {
        const found = foundOf(value.expression, scope);
        if (found !== null) {
            writableFound(node, found, scope);
            return value;
        }
        // Values are immutable: a write replaces the whole component value.
        const inner = value.expression.kind === "element" ? foundOf(value.expression.object, scope) : null;
        if (inner !== null) return fail(node, "component values are immutable; write the whole value");
    }
    if (node.type !== "Identifier") return fail(node, "values are immutable; assign a whole new value to a let local");
    const name = root(node);
    const local = name === undefined ? undefined : findLocal(scope, name);
    if (value.kind === "dynamic" && (local?.mutable !== true || node.type !== "Identifier")) return fail(node, "resources, args and lookup results are read-only in kernels");
    if (local === undefined) return fail(node, "this can't be assigned in a kernel");
    if (!local.mutable) return fail(node, `${name} is const`);
    return value;
};

/** Pairs a target with assigned data, leaf by leaf. */
const pair = (node: Node, target: Value, data: Data, scope: Scope): readonly ScalarStore[] => {
    const unit = scope.unit;
    switch (target.kind) {
        case "component": {
            const leaves = leavesOf(data);
            if (target.path.length === 0 && data.kind !== "leaf") {
                unit.shapes.add(`{ component: ${target.component}, leaves: ${JSON.stringify(leaves.map(leaf => leaf.path))} }`);
            }
            return leaves.map(leaf => ({
                target: { kind: "column", column: fieldColumn(unit, target.component, [...target.path, ...leaf.path]) }, value: leaf.expression, component: target.component,
            }));
        }
        // Each leaf of a struct of an array written alone, at its path, which registering the kernel checks is a leaf.
        case "arrayItem":
            return leavesOf(data).map(leaf => ({
                target: { kind: "array", array: target.array, element: target.element, checked: target.checked, path: [...target.path, ...leaf.path] }, value: leaf.expression, component: undefined,
            }));
        case "scalar": case "dynamic": {
            const found = foundOf(target.expression, scope);
            if (found !== null) {
                const leaves = leavesOf(data);
                const lookup = unit.signature.lookups[found.lookup];
                unit.lookupShapes.add(`{ lookup: ${found.lookup}, component: ${lookup?.read[found.read] ?? ""}, leaves: ${JSON.stringify(leaves.map(leaf => leaf.path))} }`);
                return leaves.map(leaf => ({ target: { kind: "lookup", ...found, path: leaf.path }, value: leaf.expression, component: undefined }));
            }
            return data.kind === "leaf" ? [{ target: localTarget(node, target.expression, scope), value: data.expression, component: undefined }] : fail(node, "can't assign a tuple or struct to a scalar");
        }
        case "tuple":
            return data.kind === "tuple" && data.items.length === target.items.length
                ? target.items.flatMap((item, index) => pair(node, item, data.items[index], scope))
                : fail(node, "the assigned value must have the same shape");
        case "struct":
            if (data.kind !== "struct") return fail(node, "the assigned value must have the same shape");
            return target.fields.flatMap(([name, field]) => {
                const source = data.fields.find(([sourceName]) => sourceName === name);
                return source ? pair(node, field, source[1], scope) : fail(node, `the assigned value has no field ${name}`);
            });
        default:
            return fail(node, `can't assign to ${describeValue(target)}`);
    }
};

/**
 * Whether giving a snapshot `value` sets something it then reads: whether it's missing is set first, then its leaves,
 * so a scalar, one leaf, only by reading the first.
 */
const readsAssigned = (value: Value, snapshot: Snapshot): boolean => {
    if (value.kind !== "scalar") return readsSnapshot(value, snapshot);
    const held = new Set([...snapshot.held.values()].map(item => item.local));
    return references(value.expression, node => node.kind === "local" && held.has(node.local));
};

/** Whether a value reads what a snapshot holds. */
const readsSnapshot = (value: Value, snapshot: Snapshot): boolean => {
    const locals = snapshotLocals(snapshot);
    const inExpression = (expression: Expression): boolean => references(expression, node => node.kind === "local" && locals.has(node.local));
    switch (value.kind) {
        case "tuple": return value.items.some(item => readsSnapshot(item, snapshot));
        case "struct": return value.fields.some(([, field]) => readsSnapshot(field, snapshot));
        case "snapshot": return value.snapshot === snapshot;
        case "scalar": case "dynamic": return inExpression(value.expression);
        case "arrayItem": return inExpression(value.element);
        default: return false;
    }
};

const collect = (pattern: Pattern, value: Value, scope: Scope, out: Out): readonly Store[] => {
    switch (pattern.type) {
        case "ArrayPattern":
            return pattern.elements.flatMap((element, index) => element === null ? []
                : element.type === "RestElement" ? fail(element, "rest elements are not in the kernel subset")
                : collect(element, access(value, { kind: "static", name: index }, element, scope, false), scope, out));
        case "ObjectPattern":
            return pattern.properties.flatMap(property => property.type === "RestElement"
                ? fail(property, "rest elements are not in the kernel subset")
                : collect(property.value, access(value, propertyKey(property, scope, out), property, scope, false), scope, out));
        case "Identifier": case "MemberExpression": {
            const target = targetValue(pattern, scope, out);
            if (target.kind === "snapshot" && pattern.type === "Identifier") return [{ target: { kind: "snapshot", snapshot: target.snapshot, node: pattern }, value }];
            return pair(pattern, target, toData(value, pattern, scope), scope);
        }
        default:
            return failPattern(pattern);
    }
};

/** Whether `value` reads what `target` writes. */
const reads = (value: Expression, target: Store["target"]): boolean => references(value, node => target.kind === "snapshot" ? node.kind === "local" && snapshotLocals(target.snapshot).has(node.local)
    : target.kind === "local"
    ? node.kind === "local" && node.local === target.local
    : target.kind === "column" ? node.kind === "column" && node.column === target.column
    : target.kind === "lookup" ? node.kind === "element" && node.object.kind === "local" && node.object.local === target.local
    : target.kind === "array" ? node.kind === "arrayElement" && node.array.kind === target.array.kind && (node.array.kind === "column" ? target.array.kind === "column" && node.array.column === target.array.column : target.array.kind === "resource" && node.array.index === target.array.index)
    : (node.kind === "resourceElement" || node.kind === "resource") && node.index === target.index);

/**
 * Emits stores as if every right-hand leaf were evaluated first, so `[a, b] = [b, a]` swaps: a leaf that reads an
 * earlier store's target is copied to a temporary first. Each written component is stamped once.
 */
const emit = (stores: readonly Store[], scope: Scope, out: Out): void => {
    const unit = scope.unit;
    const snapshots = new Map<Store, Value>();
    // A value read after an earlier store, or from what it replaces, is held first.
    for (const store of stores) {
        if (isSnapshotStore(store)) snapshots.set(store, stores.length > 1 || readsAssigned(store.value, store.target.snapshot) ? declared(store.target.node, store.value, "const", scope, out) : store.value);
    }
    const values = stores.map((store, index): Expression => {
        if (isSnapshotStore(store)) return number(0);
        if (!stores.slice(0, index).some(earlier => reads(store.value, earlier.target))) return store.value;
        const temporary = fresh(unit, "t");
        out.push(set(unit, temporary, store.value, "const"));
        return local(temporary);
    });
    stores.forEach((store, index) => {
        if (isSnapshotStore(store)) {
            const { snapshot, node } = store.target;
            const value = snapshots.get(store) ?? store.value;
            out.push(assignSnapshot(unit, snapshot, sourceOf(value, node, scope)));
            shapeAs(snapshot, value, scope);
            return requireWhole(snapshot, node);
        }
        const { target } = store;
        out.push(target.kind === "local" ? set(unit, target.local, values[index], undefined)
            : target.kind === "column" ? { kind: "store", column: target.column, value: values[index] }
            : target.kind === "lookup" ? { kind: "lookupStore", local: target.local, lookup: target.lookup, read: target.read, path: target.path, value: values[index] }
            : target.kind === "array" ? { kind: "arrayStore", array: target.array, element: target.element, value: values[index], checked: target.checked, path: target.path }
            : { kind: "resourceStore", index: target.index, element: target.element, value: values[index] });
    });
    const stamped = new Set<string>();
    for (const { target } of stores) {
        if (target.kind !== "lookup" || stamped.has(`${target.local}:${target.read}`)) continue;
        stamped.add(`${target.local}:${target.read}`);
        out.push({ kind: "lookupStamp", local: target.local, lookup: target.lookup, read: target.read });
    }
    for (const component of new Set(stores.flatMap(store => isSnapshotStore(store) || store.component === undefined ? [] : [store.component]))) {
        out.push({ kind: "stamp", ...changedColumns(unit, component) });
    }
};

/** A scalar read-modify-write target. */
const compoundStore = (node: SourceExpression | Pattern, operator: string, operand: Expression, scope: Scope, out: Out): Store => {
    if (!isBinary(operator)) return fail(node, `${operator}= is not in the kernel subset`);
    const target = targetValue(node, scope, out);
    const unit = scope.unit;
    const combine = (current: Expression): Expression => ({ kind: "binary", operator, left: current, right: operand });
    switch (target.kind) {
        case "component":
            requireReadable(node, scope, target.component);
            return {
                target: { kind: "column", column: fieldColumn(unit, target.component, target.path) },
                value: combine(fieldRead(unit, target.component, target.path)), component: target.component,
            };
        case "snapshot": {
            // Its value is a number from here on, whatever it was.
            if (node.type !== "Identifier") return fail(node, "values are immutable; assign a whole new value to a let local");
            return { target: { kind: "snapshot", snapshot: target.snapshot, node }, value: scalarValue(combine(local(snapshotLeaf(unit, target.snapshot, target.path)))) };
        }
        case "arrayItem": {
            const { array, element, checked, path } = target;
            return { target: { kind: "array", array, element, checked, path }, value: combine({ kind: "arrayElement", array, element, checked, path }), component: undefined };
        }
        case "scalar": case "dynamic": {
            const found = foundOf(target.expression, scope);
            if (found !== null) {
                unit.lookupShapes.add(`{ lookup: ${found.lookup}, component: ${unit.signature.lookups[found.lookup]?.read[found.read] ?? ""}, leaves: [[]] }`);
                return { target: { kind: "lookup", ...found, path: [] }, value: combine(target.expression), component: undefined };
            }
            const stored = localTarget(node, target.expression, scope);
            const current = stored.kind === "element" ? { kind: "resourceElement" as const, index: stored.index, element: stored.element } : target.expression;
            return { target: stored, value: combine(current), component: undefined };
        }
        default:
            return fail(node, `compound assignment needs a scalar, not ${describeValue(target)}`);
    }
};

/**
 * `array = array.map(callback)`, an array of the row's or a resource's replaced whole by a map of itself, which keeps
 * its length: a loop over its elements, the callback inlined with its element, held whole as its leaves, and index,
 * each element's leaves stored in place. A callback reading another element of the array would read it already
 * replaced, so that fails, and the system runs as written. False where the assignment isn't such a map.
 */
const mapReplace = (node: AssignmentExpression, scope: Scope, out: Out): boolean => {
    const { right } = node;
    if (right.type !== "CallExpression" || right.callee.type !== "MemberExpression" || right.callee.computed || right.callee.property.type !== "Identifier"
        || right.callee.property.name !== "map" || right.arguments.length !== 1) return false;
    const [callback] = right.arguments;
    if (callback === undefined || (callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression")) return false;
    const unit = scope.unit;
    const probe: Out = [];
    const target = unit.expression(node.left, scope, probe);
    if (target.kind !== "array" || probe.length > 0) return false;
    const source = unit.expression(right.callee.object, scope, out);
    if (source.kind !== "array") return false;
    const { array, structs } = target;
    const identity = arrayIdentity(array);
    if (arrayIdentity(source.array) !== identity) return fail(node, "a kernel replaces an array whole only by a map of itself, which it writes in place: run the system as written to fill it from another");
    if (callback.params.length > 2 || callback.async || callback.generator) return fail(callback, "a map replacing an array in a kernel takes an element and its index");
    const component = array.kind === "column" ? arrayComponentOf(unit, array.column) : undefined;
    if (component !== undefined) {
        requireWritable(node, scope, component);
        unit.arrayWrites.add(component);
    }
    else if (array.kind === "resource") unit.resourceWrites.add(array.index);
    const outer = childScope(scope);
    const index = fresh(unit, "k");
    out.push(set(unit, index, number(0), "let"));
    outer.facts.push({ local: index, array: identity, high: 0 });
    const exit = label(unit);
    const repeat = label(unit);
    const next = label(unit);
    const body: Out = [];
    const inner = childScope(outer, { exit, next });
    const element = local(index);
    const item: Value = structs ? { kind: "arrayItem", array, element, checked: false, path: [] } : scalarValue({ kind: "arrayElement", array, element, checked: false, path: [] });
    const [first, second] = callback.params;
    const before = unit.replacing;
    const replacing = { identity, index, reads: false };
    unit.replacing = replacing;
    if (first !== undefined) bind(first, item, "parameter", inner, body);
    if (second !== undefined) bind(second, scalarValue(element), "parameter", inner, body);
    const value = callback.body.type === "BlockStatement"
        ? helperBlock("map", [{ statements: callback.body.body, scope: inner }], callback.body, body)
        : unit.expression(callback.body, inner, body);
    const stores = pair(node, item, toData(value, callback, inner), inner);
    unit.replacing = before;
    if (replacing.reads) return fail(callback, "this map reads other elements of the array it replaces, which a kernel writes in place, so it would read them replaced: run the system as written");
    emit(stores, inner, body);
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
    return true;
};

const logical = new Set(["&&=", "||=", "??="]);

/** Compiles an assignment statement. */
export const assign = (node: AssignmentExpression, scope: Scope, out: Out): void => {
    if (node.operator === "=") {
        if (mapReplace(node, scope, out)) return;
        // Only the world's thread allocates records, so a GPU kernel keeps an array's length.
        if (scope.unit.target === "gpu" && scope.unit.expression(node.left, scope, []).kind === "array") {
            return fail(node, "a GPU kernel writes an array's elements in place, keeping its length: the world's thread allocates a new one, so run the system on the CPU to give it a whole new value");
        }
        const value = scope.unit.expression(node.right, scope, out);
        return emit(collect(node.left, value, scope, out), scope, out);
    }
    if (logical.has(node.operator)) return fail(node, `${node.operator} is not in the kernel subset`);
    const operand = toData(scope.unit.expression(node.right, scope, out), node.right, scope);
    if (operand.kind !== "leaf") return fail(node.right, "compound assignment needs a scalar");
    emit([compoundStore(node.left, node.operator.slice(0, -1), operand.expression, scope, out)], scope, out);
};

/** Compiles `x++`, `--x` and friends as statements. */
export const update = (node: UpdateExpression, scope: Scope, out: Out): void =>
    emit([compoundStore(node.argument, node.operator === "++" ? "+" : "-", number(1), scope, out)], scope, out);

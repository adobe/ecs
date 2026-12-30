// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node } from 'estree';
import { componentRead, fieldRead } from './columns.js';
import { fail } from './failure.js';
import type { Scope } from './scope.js';
import { local, type Expression } from './ir.js';
import type { Path } from '../world/kernel.js';
import { isWhole, shapeAt, shapeOf, shapeOfItems, unreadable, wholeMessage } from './shapes.js';
import { snapshotLeaf } from './snapshot.js';
import { describeValue, type Value } from './value.js';

/** The `rowLeaves` index of a leaf bodies read of a lookup's rows, listed once. */
const rowLeafIndex = (unit: Scope["unit"], lookup: number, read: number, path: readonly (number | string)[]): number => {
    const text = JSON.stringify([lookup, read, path]);
    const index = unit.rowLeaves.indexOf(text);
    if (index >= 0) return index;
    unit.rowLeaves.push(text);
    return unit.rowLeaves.length - 1;
};

/** A component in `write` is readable too. */
export const requireReadable = (node: Node, scope: Scope, component: string): void => {
    const { signature } = scope.unit;
    if (!signature.read.has(component) && !signature.write.has(component)) fail(node, `${component} is not in components read or write`);
    scope.unit.used.read.add(component);
};

/** Fails for `up?.[key]`, `undefined` where there's no parent, but where a fallback replaces it. */
export const requirePresent = (value: Value, node: Node): void => {
    if (value.kind === "component" && value.optional === true) fail(node, "up is read only where it isn't null: test up === null first, or give up?.[key] a fallback with ??");
};

/** Fails where a component's type, if the build reads it, has no number or boolean at `path`. */
const requireStored = (node: Node, scope: Scope, component: string, path: Path): void => {
    const problem = unreadable(scope.unit, component, path);
    if (problem !== null) fail(node, problem);
};

/** A value used as a number or boolean. A component of unknown shape is read as a scalar. */
export const scalar = (value: Value, node: Node, scope: Scope): Expression => {
    if (isWhole(shapeOf(scope.unit, value))) return fail(node, wholeMessage);
    switch (value.kind) {
        case "scalar": case "dynamic": case "found":
            return value.expression;
        case "component":
            requirePresent(value, node);
            requireStored(node, scope, value.component, value.path);
            if (value.up === true) return componentRead(scope.unit, value);
            requireReadable(node, scope, value.component);
            return fieldRead(scope.unit, value.component, value.path);
        case "snapshot":
            return local(snapshotLeaf(scope.unit, value.snapshot, value.path));
        // A member of a struct in an array, a leaf at its path, which registering the kernel checks is one.
        case "arrayItem":
            if (value.path.length === 0) return fail(node, "a kernel reads a struct of an array by its members");
            if (shapeAt(shapeOfItems(scope.unit, value.array), value.path) === null) return fail(node, `an element of this array has no [${value.path.join(", ")}]`);
            return { kind: "arrayElement", array: value.array, element: value.element, checked: value.checked, path: value.path };
        // A row tests as found, so a unique index's result compares with null as a lookup's does.
        case "indexed":
            return { kind: "rowFound", row: value.first, lookup: value.lookup };
        case "indexRow":
            return { kind: "rowFound", row: value.row, lookup: value.lookup };
        case "rowRead":
            requireStored(node, scope, scope.unit.signature.lookups[value.lookup]?.read[value.read] ?? "", value.path);
            return { kind: "rowLeaf", row: value.row, lookup: value.lookup, leaf: rowLeafIndex(scope.unit, value.lookup, value.read, value.path) };
        default:
            return fail(node, `expected a number or boolean, not ${describeValue(value)}`);
    }
};

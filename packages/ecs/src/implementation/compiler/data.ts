// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node } from 'estree';
import type { Path } from '../world/kernel.js';
import { fail } from './failure.js';
import type { Expression } from './ir.js';
import type { Scope } from './scope.js';
import { local } from './ir.js';
import { snapshotLeaf, type Snapshot } from './snapshot.js';
import type { Value } from './value.js';

/** A value with a statically known shape: scalar leaves as expressions. */
export type Data =
    | { readonly kind: "leaf"; readonly expression: Expression }
    | { readonly kind: "tuple"; readonly items: readonly Data[] }
    | { readonly kind: "struct"; readonly fields: readonly (readonly [string, Data])[] };

/**
 * A snapshot's value at `path`, shaped by the leaves below it the body has used or assigned: a tuple up to the highest
 * element used, or a struct of the fields used. With none, it is one leaf.
 */
export const snapshotData = (unit: Scope["unit"], snapshot: Snapshot, path: Path): Data => {
    const below = [...snapshot.named, ...[...snapshot.leaves.values()].map(leaf => leaf.path)]
        .filter(leaf => leaf.length > path.length && path.every((item, index) => leaf[index] === item));
    const next = below.map(item => item[path.length]);
    if (next.length === 0) return { kind: "leaf", expression: local(snapshotLeaf(unit, snapshot, path)) };
    if (next.every(item => typeof item === "number")) {
        const length = Math.max(...next.filter((item): item is number => typeof item === "number")) + 1;
        return { kind: "tuple", items: Array.from({ length }, (_, index) => snapshotData(unit, snapshot, [...path, index])) };
    }
    const names = [...new Set(next.filter((item): item is string => typeof item === "string"))];
    return { kind: "struct", fields: names.map(name => [name, snapshotData(unit, snapshot, [...path, name])]) };
};

export type Leaf = { readonly path: Path; readonly expression: Expression };

export const leavesOf = (data: Data, prefix: Path = []): readonly Leaf[] => {
    switch (data.kind) {
        case "leaf": return [{ path: prefix, expression: data.expression }];
        case "tuple": return data.items.flatMap((item, index) => leavesOf(item, [...prefix, index]));
        case "struct": return data.fields.flatMap(([name, field]) => leavesOf(field, [...prefix, name]));
    }
};

/** Whether two data have leaves at the same paths, whatever the order of a struct's fields. */
export const sameShape = (a: Data, b: Data): boolean => {
    const paths = new Set(leavesOf(a).map(leaf => JSON.stringify(leaf.path)));
    const others = leavesOf(b);
    return others.length === paths.size && others.every(leaf => paths.has(JSON.stringify(leaf.path)));
};

/** Data of another's shape with its leaves in that one's order. */
export const inOrderOf = (data: Data, other: Data): readonly Leaf[] => {
    const leaves = new Map(leavesOf(data).map(leaf => [JSON.stringify(leaf.path), leaf]));
    return leavesOf(other).flatMap(leaf => leaves.get(JSON.stringify(leaf.path)) ?? []);
};

/** Rebuilds data with each leaf replaced. */
export const mapLeaves = (data: Data, map: (expression: Expression, path: Path) => Expression, prefix: Path = []): Data => {
    switch (data.kind) {
        case "leaf": return { kind: "leaf", expression: map(data.expression, prefix) };
        case "tuple": return { kind: "tuple", items: data.items.map((item, index) => mapLeaves(item, map, [...prefix, index])) };
        case "struct": return { kind: "struct", fields: data.fields.map(([name, field]) => [name, mapLeaves(field, map, [...prefix, name])]) };
    }
};

export const dataValue = (data: Data): Value => {
    switch (data.kind) {
        case "leaf": return { kind: "scalar", expression: data.expression };
        case "tuple": return { kind: "tuple", items: data.items.map(dataValue) };
        case "struct": return { kind: "struct", fields: data.fields.map(([name, field]) => [name, dataValue(field)]) };
    }
};

/** Data as a JS value, for command arguments. */
export const materialize = (data: Data): Expression => {
    switch (data.kind) {
        case "leaf": return data.expression;
        case "tuple": return { kind: "array", items: data.items.map(materialize) };
        case "struct": return { kind: "record", fields: data.fields.map(([name, field]) => [name, materialize(field)]) };
    }
};

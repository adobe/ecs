// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Path } from '../world/kernel.js';
import { record } from './booleans.js';
import { local, type Expression, type Missing, type Statement } from './ir.js';
import { isWhole, wholesOf, type Shape } from './shapes.js';
import { fresh, type Unit } from './unit.js';

/** A value a snapshot is given: what each of its leaves is, and whether what is at a path isn't missing, null where it never is. */
export type Source = {
    readonly read: (path: Path) => Expression;
    readonly present: (path: Path, missing: Missing) => Expression | null;
    /** What it is at a path, by its type. */
    readonly shape: (path: Path) => Shape;
};

/** A source with what it gives each local its snapshot has made. */
type Given = Source & { readonly values: Map<number, Expression> };

/**
 * A local holding a value whose shape the body's use of it tells. Each leaf the body uses becomes its own local, and so
 * does whether what is at a path is missing where the body tests that: each set where the snapshot is bound, and
 * wherever it's assigned, so later writes to what it was read from don't change it.
 */
export type Snapshot = {
    readonly keyword: "const" | "let";
    readonly hint: string;
    readonly leaves: Map<string, { readonly local: number; readonly path: Path }>;
    /** The paths its values' tuples and structs name, whose shape it has whether or not the body reads them. */
    readonly named: Path[];
    readonly held: Map<string, { readonly local: number; readonly path: Path; readonly missing: Missing }>;
    readonly bound: Given;
    readonly assigned: Given[];
    /** Whether what it was bound to tests the same anywhere in the row's body. */
    readonly stable: boolean;
    /** Set once it's merged as a value that is there, by its leaves alone. */
    whole: boolean;
};

const given = (source: Source): Given => ({ ...source, values: new Map() });

export const createSnapshot = (keyword: "const" | "let", hint: string, source: Source, stable = false): Snapshot =>
    ({ keyword, hint, leaves: new Map(), named: [], held: new Map(), bound: given(source), assigned: [], stable, whole: false });

const presentIn = (source: Source, path: Path, missing: Missing): Expression => source.present(path, missing) ?? { kind: "boolean", value: true };

/** Whether what a snapshot has at `path` isn't missing where this is read; null where it never is. */
export const snapshotPresence = (unit: Unit, snapshot: Snapshot, path: Path, missing: Missing): Expression | null => {
    if (snapshot.keyword === "const") {
        const present = snapshot.bound.present(path, missing);
        if (present === null || snapshot.stable) return present;
    }
    const identity = JSON.stringify([missing, path]);
    const existing = snapshot.held.get(identity);
    if (existing !== undefined) return local(existing.local);
    const held = fresh(unit, `${snapshot.hint}_present`);
    snapshot.held.set(identity, { local: held, path, missing });
    for (const source of [snapshot.bound, ...snapshot.assigned]) give(unit, source, held, presentIn(source, path, missing));
    return local(held);
};

const give = (unit: Unit, source: Given, target: number, value: Expression): void => {
    source.values.set(target, value);
    record(unit, target, value);
};

/** The local holding one leaf of `snapshot`. */
export const snapshotLeaf = (unit: Unit, snapshot: Snapshot, path: Path): number => {
    const identity = JSON.stringify(path);
    const existing = snapshot.leaves.get(identity);
    if (existing !== undefined) return existing.local;
    const leaf = fresh(unit, snapshot.hint);
    snapshot.leaves.set(identity, { local: leaf, path });
    for (const source of [snapshot.bound, ...snapshot.assigned]) give(unit, source, leaf, source.read(path));
    return leaf;
};

const sets = (snapshot: Snapshot, source: Given, declare: "const" | "let" | undefined): readonly Statement[] =>
    [...snapshot.held.values(), ...snapshot.leaves.values()].map((item): Statement => ({
        kind: "set", local: item.local, value: source.values.get(item.local) ?? { kind: "nullish", value: "undefined" }, declare,
    }));

/** What the body used of a snapshot, set where it's bound, resolved after the body is compiled. */
export const snapshotDeclaration = (snapshot: Snapshot) => (): readonly Statement[] => sets(snapshot, snapshot.bound, snapshot.keyword);

/** The statements giving a `let` snapshot another value, resolved after the body is compiled. */
export const assignSnapshot = (unit: Unit, snapshot: Snapshot, source: Source): (() => readonly Statement[]) => {
    const added = given(source);
    snapshot.assigned.push(added);
    for (const { local: held, path, missing } of [...snapshot.held.values()]) give(unit, added, held, presentIn(added, path, missing));
    for (const { local: leaf, path } of [...snapshot.leaves.values()]) give(unit, added, leaf, added.read(path));
    return () => sets(snapshot, added, undefined);
};

/** Whether a tuple or struct a snapshot holds at `path`, or inside it, may be missing as a whole, by the values it has been given so far. */
export const mayLackWhole = (snapshot: Snapshot, path: Path): boolean => {
    const sources = [snapshot.bound, ...snapshot.assigned];
    const lacks = (at: Path): boolean => sources.some(source => source.present(at, "undefined") !== null);
    const known = sources.map(source => source.shape(path)).find(isWhole);
    if (known !== undefined) return wholesOf(known).some(inner => lacks([...path, ...inner]));
    return [...snapshot.leaves.values()].some(leaf => leaf.path.length > path.length && path.every((name, index) => leaf.path[index] === name)
        && leaf.path.slice(path.length).some((_, depth) => lacks(leaf.path.slice(0, path.length + depth))));
};

/** The locals a snapshot has made. */
export const snapshotLocals = (snapshot: Snapshot): ReadonlySet<number> => new Set([...snapshot.held.values(), ...snapshot.leaves.values()].map(item => item.local));

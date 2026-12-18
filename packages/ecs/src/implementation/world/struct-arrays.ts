// © 2026 Adobe. MIT License. See /LICENSE for details.
import { samePath, viewsOf, type LinearLayout, type Path, type View, type Views } from '../../interface/registry/layout.js';

/**
 * A leaf, or a part, of every element of an array of structs: how a body's member at an index reads and writes it.
 * The build gives each site of `values[i].member` one, made once for the array's element layout (`compiler/number-arrays.ts`).
 * An index that isn't one of the array's elements reads `undefined` and writes nothing, as a typed array's.
 */
export type StructLeaf = {
    readonly items: LinearLayout;
    /** Of a scalar leaf: its view, and its element index at an element's as `index * unitStride + unitOffset`, which JS kernels read directly. */
    readonly view?: View;
    readonly unitStride?: number;
    readonly unitOffset?: number;
    readonly boolean?: boolean;
    readonly read: (array: StructArray, index: number) => unknown;
    /** Writes the value, and gives it back, as an assignment does. */
    readonly write: (array: StructArray, index: number, value: unknown) => unknown;
};

/** By element layout, its leaves and parts by path, made once. */
const leavesByItems = new WeakMap<LinearLayout, Map<string, StructLeaf>>();

/** How a member at `path` of every element of arrays laid out as `items` reads and writes, made once. */
export const structLeafOf = (items: LinearLayout, path: Path): StructLeaf => {
    let byPath = leavesByItems.get(items);
    if (byPath === undefined) leavesByItems.set(items, byPath = new Map());
    const key = JSON.stringify(path);
    let leaf = byPath.get(key);
    if (leaf === undefined) byPath.set(key, leaf = makeLeaf(items, path));
    return leaf;
};

/** Several leaves, or parts, of an element written at once, each given as an argument: a whole value's, stored with none made. */
export type StructWriter = {
    readonly items: LinearLayout;
    readonly write: (array: StructArray, index: number, ...values: unknown[]) => void;
};

/** By element layout, its writers by their paths, made once. */
const writersByItems = new WeakMap<LinearLayout, Map<string, StructWriter>>();

/**
 * How the members at `paths` of elements laid out as `items` are written at once: where each is a leaf, one generated
 * function checking the index once and storing each argument at its view and offset; else each through its leaf.
 */
export const structWriterOf = (items: LinearLayout, paths: readonly Path[]): StructWriter => {
    let byPaths = writersByItems.get(items);
    if (byPaths === undefined) writersByItems.set(items, byPaths = new Map());
    const key = JSON.stringify(paths);
    const known = byPaths.get(key);
    if (known !== undefined) return known;
    const leaves = paths.map(path => items.leaves.find(candidate => samePath(candidate.path, path)));
    let writer: StructWriter | null = null;
    if (generating && leaves.every(leaf => leaf !== undefined)) {
        const parameters = paths.map((_, k) => `x${k}`);
        const stores = leaves.map((leaf, k) => leaf === undefined ? "" : `a.views.${leaf.view}[i * ${leaf.unitStride} + ${leaf.unitOffset}] = ${leaf.scalar === "boolean" ? `x${k} ? 1 : 0` : `x${k}`};`);
        try {
            // The factory returns the write its body makes, of only numbers and views' names.
            const write: StructWriter["write"] = new Function(`return (a, i, ${parameters.join(", ")}) => { if ((i >>> 0) !== i || i >= a.length) return; ${stores.join(" ")} };`)();
            writer = { items, write };
        }
        catch {
            generating = false;
        }
    }
    if (writer === null) {
        const each = paths.map(path => structLeafOf(items, path));
        writer = { items, write: (array, index, ...values) => each.forEach((leaf, k) => leaf.write(array, index, values[k])) };
    }
    byPaths.set(key, writer);
    return writer;
};

/** The element at `index` of an array of `length`, an integer from 0 below it, else -1. */
const elementIndex = (index: number, length: number): number => (index >>> 0) === index && index < length ? index : -1;

/** Whether code can be generated here; a content security policy without `'unsafe-eval'` forbids it. */
let generating = true;

/** A scalar leaf's read and write, as straight-line code reading its view by name, or null where code can't be generated. */
const generatedLeaf = (view: string, unitStride: number, unitOffset: number, boolean: boolean): Pick<StructLeaf, "read" | "write"> | null => {
    if (!generating) return null;
    const at = `const k = (i >>> 0) === i && i < a.length ? i * ${unitStride} + ${unitOffset} : -1;`;
    try {
        // The factory returns the read and write its body makes, of only numbers and a view's name.
        const made: Pick<StructLeaf, "read" | "write"> = new Function(`return {
            read: (a, i) => { ${at} const x = a.views.${view}[k]; return ${boolean ? "x === undefined ? undefined : x !== 0" : "x"}; },
            write: (a, i, x) => { ${at} a.views.${view}[k] = ${boolean ? "x ? 1 : 0" : "x"}; return x; },
        };`)();
        return made;
    }
    catch {
        generating = false;
        return null;
    }
};

/** Follows `path` into a value, undefined where it doesn't reach. */
const at = (value: unknown, path: Path): unknown => {
    let current = value;
    for (const key of path) current = typeof current === "object" && current !== null ? Reflect.get(current, key) : undefined;
    return current;
};

const makeLeaf = (items: LinearLayout, path: Path): StructLeaf => {
    const leaf = items.leaves.find(candidate => samePath(candidate.path, path));
    if (leaf !== undefined) {
        const { view, unitStride, unitOffset } = leaf;
        const boolean = leaf.scalar === "boolean";
        const generated = generatedLeaf(view, unitStride, unitOffset, boolean);
        if (generated !== null) return { items, view, unitStride, unitOffset, boolean, ...generated };
        return {
            items, view, unitStride, unitOffset, boolean,
            read: (array, index) => {
                const k = elementIndex(index, array.length);
                const x = array.views[view][k < 0 ? -1 : k * unitStride + unitOffset];
                return boolean ? x === undefined ? undefined : x !== 0 : x;
            },
            write: (array, index, value) => {
                const k = elementIndex(index, array.length);
                array.views[view][k < 0 ? -1 : k * unitStride + unitOffset] = boolean ? value ? 1 : 0 : Number(value);
                return value;
            },
        };
    }
    // A part: a tuple or struct of leaves, read as a copy and written leaf by leaf.
    const parts = items.leaves.filter(candidate => path.every((key, i) => candidate.path[i] === key));
    if (parts.length === 0) throw new Error(`An array's elements have no member at [${path.join(", ")}].`);
    return {
        items,
        read: (array, index) => {
            const k = elementIndex(index, array.length);
            return k < 0 ? undefined : at(items.read(array.views, k), path);
        },
        write: (array, index, value) => {
            const k = elementIndex(index, array.length);
            if (k < 0) return value;
            if (path.length === 0) {
                items.write(array.views, k, value);
                return value;
            }
            for (const part of parts) {
                const x = at(value, part.path.slice(path.length));
                array.views[part.view][k * part.unitStride + part.unitOffset] = part.scalar === "boolean" ? x ? 1 : 0 : Number(x);
            }
            return value;
        },
    };
};

/**
 * An array of structs as a system holds it: its elements laid out as `items`, a struct column's layout, in a record's
 * bytes or its own, which `views` see. Bodies read and write its members through `leaf`, which the build calls once
 * per site; iterating it, `at` and `toArray` give copies, plain objects.
 */
export class StructArray {
    declare readonly views: Views;
    declare readonly length: number;
    declare readonly items: LinearLayout;
    constructor(buffer: ArrayBufferLike, byteOffset: number, length: number, items: LinearLayout) {
        this.views = viewsOf(buffer, byteOffset, length * items.stride);
        this.length = length;
        this.items = items;
    }
    /** How a member at `path` of every element reads and writes, `[]` the element whole. */
    leaf(path: Path): StructLeaf {
        return structLeafOf(this.items, path);
    }
    /** How the members at `paths` of its elements are written at once, each given as an argument. */
    writer(paths: readonly Path[]): StructWriter {
        return structWriterOf(this.items, paths);
    }
    /** Where its elements start in their buffer, which a WASM kernel addresses a resource's at. */
    get byteOffset(): number {
        return this.views.u8.byteOffset;
    }
    /** A copy of the element at `index`, or undefined for one it doesn't have. */
    at(index: number): unknown {
        const k = elementIndex(index, this.length);
        return k < 0 ? undefined : this.items.read(this.views, k);
    }
    /** A copy of every element, as an array of plain objects. */
    toArray(): unknown[] {
        const elements = new Array<unknown>(this.length);
        for (let k = 0; k < this.length; k++) elements[k] = this.items.read(this.views, k);
        return elements;
    }
    *[Symbol.iterator](): IterableIterator<unknown> {
        for (let k = 0; k < this.length; k++) yield this.items.read(this.views, k);
    }
}

/** Writes `values` into `array` element by element: from another array of the same layout, its bytes. */
export const setStructs = (array: StructArray, values: ArrayLike<unknown>): void => {
    if (values instanceof StructArray && values.items === array.items) {
        array.views.u8.set(values.views.u8);
        return;
    }
    const { items, views } = array;
    const from = values instanceof StructArray ? values : null;
    for (let k = 0; k < array.length; k++) items.write(views, k, from === null ? values[k] : from.at(k));
};

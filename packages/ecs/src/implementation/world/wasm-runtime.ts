// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { LinearLayout, View } from '../../interface/registry/layout.js';
import type { ProgramCommand } from './kernel.js';

/** What a value is, for strict equality: JS `true === 1` is false, but both are 1 here. */
export type Type = "number" | "boolean" | "mixed";

/**
 * Where column `k`'s value for a row is: at its address plus `row * stride + offset` bytes, through `view`.
 * Entity columns are dense f64 and tick columns dense u32. `boolean` columns read as 0 or 1.
 */
/** How an array of structs lays out its elements: `stride` bytes each, each leaf at its offset in its view. */
export type ArrayItems = {
    readonly stride: number;
    readonly leaves: readonly { readonly path: readonly (number | string)[]; readonly view: View; readonly offset: number; readonly boolean: boolean }[];
};

/** An array of structs' element layout, as WASM addresses its leaves. */
export const itemsOf = (items: LinearLayout): ArrayItems => ({
    stride: items.stride,
    leaves: items.leaves.map(leaf => ({ path: leaf.path, view: leaf.view, offset: leaf.offset, boolean: leaf.scalar === "boolean" })),
});

export type WasmColumn = {
    readonly view: View;
    readonly stride: number;
    readonly offset: number;
    readonly boolean: boolean;
    /** Columns of one component share its bytes; -1 for entity and tick columns. */
    readonly component: number;
    /** A tick column nothing observes: its stamps are dropped. */
    readonly muted?: boolean;
    /** The least and greatest integer an integer column's values are declared to hold; a value outside them is unspecified. */
    readonly range?: readonly [number, number];
    /** A column of a component the call's archetype may lack, read and written only where `present` proves it's there. */
    readonly optional?: true;
    /** The entity column, whose values are integers below 2^53. */
    readonly entity?: boolean;
    /** An array of numbers' column of its records' handles, and the view its elements are stored in. */
    readonly element?: View;
    /** An array of structs' column of its records' handles, and its elements' layout: their stride, and each leaf's view and offset. */
    readonly items?: ArrayItems;
};

/**
 * A scalar parameter: a leaf of a resource or of `args`, the same for every call of a run, or of the call's archetype's
 * value of a shared component, `KernelDescription.shared[index]`, in `scalars` order.
 */
export type WasmScalar =
    | { readonly source: "resource"; readonly index: number; readonly path: readonly (number | string)[] }
    | { readonly source: "args"; readonly path: readonly (number | string)[] }
    | { readonly source: "shared"; readonly index: number; readonly path: readonly (number | string)[] };

/** The scalar parameter a resource's, the input's or a shared value's leaf is read from. */
export const scalarOfExpression = (expression: { readonly kind: "resource" | "shared"; readonly index: number; readonly path: readonly (number | string)[] } | { readonly kind: "args"; readonly path: readonly (number | string)[] }): WasmScalar =>
    expression.kind === "args" ? { source: "args", path: expression.path } : { source: expression.kind, index: expression.index, path: expression.path };

/**
 * A lookup's directory in shared memory: one record of `1 + reads + watched` i32 words per archetype id, a match flag,
 * then the column address of each component the lookup reads, then the `changed` tick column address of each it
 * watches, 0 for one keeping no ticks. `leaf` places a scalar leaf of read component `read`; read `reads` of a lookup
 * that watches is its `changed`. `structured` is whether read component `read` is a tuple or struct of leaves in
 * linear memory, whose values are always truthy.
 */
export type WasmLookup = {
    readonly reads: number;
    readonly watched?: number;
    /** The reads it writes, whose `changed`, chunk and block tick columns' addresses its records hold after the watched ones. */
    readonly written?: readonly number[];
    readonly leaf: (read: number, path: readonly (number | string)[]) => Omit<WasmColumn, "component"> | null;
    readonly structured: (read: number) => boolean;
};

/** Where a probe's value goes in the key's words, and the stored type it's converted to first. */
export type WasmKeyValue = { readonly word: number; readonly scalar: "f32" | "f64" | "i32" | "u32" | "boolean"; readonly view: View };

/**
 * A call site of a lookup through an index: where its values go in the key's words, in order. A hash index takes the
 * whole key; a sorted one a prefix, the first `prefixWords` words compared, and possibly a comparison on the next
 * part, each operator's operand values and the words compared with them.
 */
export type WasmProbe = {
    readonly values: readonly WasmKeyValue[];
    readonly prefixWords: number;
    readonly comparisons: readonly { readonly operator: string; readonly values: readonly WasmKeyValue[]; readonly words: number }[] | null;
};

/**
 * A lookup through an index: its structure, its key's words, what a hash index's bucket records or a sorted index's
 * entries hold per entry, its probes, the leaves bodies read of its rows (read index and column), and how many
 * components it watches. Its directory records are a match flag, the archetype's entities address, then each read's.
 */
export type WasmIndexLookup = {
    readonly kind: "hash" | "sorted";
    readonly words: number;
    readonly stride: number;
    readonly probe: (probe: number) => WasmProbe | null;
    readonly rowLeaf: (leaf: number) => { readonly read: number; readonly column: Omit<WasmColumn, "component"> } | null;
    readonly watched: number;
};

/** The parameters each lookup through an index takes, after the lookup parameters, all as f64. */
export const indexParameterCount = (lookup: WasmIndexLookup): number => lookup.kind === "hash" ? 7 + lookup.watched : 11 + lookup.watched;

export type WasmKernel = {
    /** Compile asynchronously: browsers limit synchronous compiles on the main thread. */
    readonly bytes: Uint8Array<ArrayBuffer>;
    /** Which resource and args leaves the caller passes, after the column addresses. */
    readonly scalars: readonly WasmScalar[];
    /** The JS functions it imports, by name. */
    readonly imports: readonly string[];
    /** Whether it runs rows several at a time with SIMD: in f32 at storage precision, or in f64 as the body computes. */
    readonly vectorized: boolean;
    /**
     * How its SIMD lanes run: four f32s or two f64s a vector; `interleaved`, four rows transposed into a vector a field;
     * null when it runs a row at a time.
     */
    readonly lanes: "f32" | "f64" | "interleaved" | null;
};

/** Imported operations that aren't `Math` functions. */
const operations: { readonly [name: string]: (a: number, b: number) => number } = {
    remainder: (a, b) => a % b,
    power: (a, b) => a ** b,
};

/**
 * A kernel's WASM appends each command it issues to a block its caller gives it, `commandBytes` each: the entity and the
 * number an add gives, f64s, then the command's index in its program, an i32. It hands the block back, by the bytes
 * used, through the import `takeCommands`, whenever it's full and once its rows are done, so the caller issues them in
 * order as its JS kernel would, and none is ever dropped.
 */
export const commandBytes = 24;
export const commandBlockBytes = 1024 * commandBytes;
export const takeCommands = "takeCommands";
export type TakeCommands = (bytes: number) => number;
/** f64s from one command of a block to the next. */
export const commandStride = commandBytes / 8;

/**
 * Issues commands `from` up to `to` of a block, all `command`: `block[k * commandStride]` is each's entity, and the word
 * after it the number it gives.
 */
export type IssueCommands = (command: ProgramCommand, block: Float64Array, from: number, to: number) => void;

/** Takes the commands in the block at `address` of `buffer`, giving `issue` each stretch of one command, in order. */
export const commandTaker = (buffer: ArrayBufferLike, address: number, commands: readonly ProgramCommand[], issue: IssueCommands): TakeCommands => {
    const block = new Float64Array(buffer, address, commandBlockBytes / 8);
    const indexes = new Int32Array(buffer, address, commandBlockBytes / 4);
    const indexAt = (command: number): number => indexes[(command * commandStride + 2) * 2];
    return bytes => {
        const count = bytes / commandBytes;
        for (let from = 0, to = 0; from < count; from = to) {
            const index = indexAt(from);
            for (to = from + 1; to < count && indexAt(to) === index;) to++;
            issue(commands[index], block, from, to);
        }
        return 0;
    };
};

/** No shared values: a call of a kernel reading none, or before its archetype is known. */
export const noSharedValues: readonly unknown[] = [];

/**
 * Reads a scalar parameter's value from the resources and args of a run, and the shared values of the call's
 * archetype; booleans become 0 or 1.
 */
export const scalarValue = (scalar: WasmScalar, resources: readonly unknown[], args: unknown, shared: readonly unknown[] = noSharedValues): number => {
    let value: unknown = scalar.source === "args" ? args : scalar.source === "shared" ? shared[scalar.index] : resources[scalar.index];
    for (const key of scalar.path) value = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
    return Number(value);
};

/** Reads each scalar parameter's value from the resources and args of a run, and a call's shared values. */
export const scalarValues = (scalars: readonly WasmScalar[], resources: readonly unknown[], args: unknown, shared: readonly unknown[] = noSharedValues): number[] =>
    scalars.map(scalar => scalarValue(scalar, resources, args, shared));

/** The `run` export of an instantiated kernel module: `lastRun` below 0 passes every row. */
export type WasmRun = (start: number, end: number, tick: number, lastRun: number, ...values: number[]) => void;

export const instantiateWasm = async (module: WebAssembly.Module, memory: WebAssembly.Memory, imports: readonly string[], commands: TakeCommands | null = null): Promise<WasmRun> => {
    const instance = await WebAssembly.instantiate(module, { env: { memory }, math: importsOf(imports, commands) });
    const run: unknown = instance.exports.run;
    if (typeof run !== "function") throw new Error("A WASM kernel has no run export.");
    // The generator always exports `run` with this signature.
    return run as WasmRun;
};

/** The JS functions a kernel's imports name. */
export const importsOf = (names: readonly string[], commands: TakeCommands | null = null): { readonly [name: string]: (...values: number[]) => number } => {
    const functions: { [name: string]: (...values: number[]) => number } = {};
    for (const name of names) {
        const operation = name === takeCommands ? commands ?? undefined : operations[name];
        const math: unknown = Reflect.get(Math, name);
        if (operation !== undefined) functions[name] = operation;
        else if (typeof math === "function") functions[name] = (...values: number[]) => Number(Reflect.apply(math, Math, values));
    }
    return functions;
};

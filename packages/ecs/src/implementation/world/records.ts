// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Layout, LinearLayout, TypedArray, View, Views } from '../../interface/registry/layout.js';
import { setStructs, StructArray } from './struct-arrays.js';
import { coveringBuffer, type Memory } from './memory.js';

// Records in shared memory (design.md, "A string's storage" and "An array's storage"): a string's or an array of
// numbers' column holds a handle per row, to a record in the world's memory, which every thread reads, or 0 for `null`,
// since offset 0 is the directory's header. A record is 8-byte aligned, at byte `handle * 8`: the bytes it holds, its
// generation, then those bytes: a string's UTF-16 code units, an array's elements. Only the world's thread writes
// records: a write of a whole value makes a new one, or for an array of the same length writes the one it has, and
// lets the old one go, freed once no reader may hold it. A string's record never changes; a system writing an array
// writes its elements in place. The world's thread keeps each value too, which it reads: a string as it is, an array
// as a typed array of its elements over its record. It keeps strings' records only while a joined thread may read
// them, from the first thread's share until the last is gone, and arrays' always, which kernels read in WASM.

/** A thread's records: reading them, and on the world's thread, writing and freeing them. */
export type RecordStore = {
    /** Whether this thread writes records: only the world's does. */
    readonly writes: boolean;
    /** Whether the world keeps records of its strings, while a joined thread may read them; arrays' it always keeps. */
    active: boolean;
    /** The text of the record `handle` names, decoded once per record and kept while its generation is the same. */
    readonly read: (handle: number) => string;
    /** A new record holding `text`, by its handle. */
    readonly write: (text: string) => number;
    /** A view of the elements of the array record `handle` names, of `element`'s type. */
    readonly view: (handle: number, element: View) => TypedArray;
    /** A new record holding `values` as elements of `element`'s type, by its handle. */
    readonly writeArray: (values: ArrayLike<number>, element: View) => number;
    /** A new record of `length` elements laid out as `items`, its bytes left to the caller, by its handle. */
    readonly allocateStructs: (length: number, items: LinearLayout) => number;
    /** The array of structs, laid out as `items`, the record `handle` names: kept while its generation is the same on a reader. */
    readonly structs: (handle: number, items: LinearLayout) => StructArray;
    /** A new record of the same bytes, 0 for 0, for a copy a reader on another thread holds past its row's sync points. */
    readonly copy: (handle: number) => number;
    /** Lets a record go, 0 for none: it's freed at the end of the second sync point from now, when no reader holds it. */
    readonly retire: (handle: number) => void;
    /** At the end of each sync point: frees the records let go before the last one. */
    readonly settle: () => void;
};

/** What a cached record's text or view was made from: its handle's generation at the time. */
type Cached = { generation: number; text: string; view: TypedArray | StructArray | null };

/** Code units decoded by one call of `String.fromCharCode`, which takes them as arguments. */
const decodeChunk = 4096;

const decode = (units: Uint16Array, start: number, length: number): string => {
    if (length <= 8) {
        let text = "";
        for (let i = 0; i < length; i++) text += String.fromCharCode(units[start + i]);
        return text;
    }
    let text = "";
    for (let at = 0; at < length; at += decodeChunk) {
        const chunk: string = Reflect.apply(String.fromCharCode, null, units.subarray(start + at, start + Math.min(length, at + decodeChunk)));
        text += chunk;
    }
    return text;
};

/** A record's bytes for `bytes` of its own: its two words, then them, rounded up to 8. */
const recordBytes = (bytes: number): number => (8 + bytes + 7) & ~7;

/** Records at most this many bytes are carved from slabs, by power-of-two size from 16; larger ones are the arena's blocks. */
const slabbed = 512;
const slabBytes = 65536;
/** Slab size classes, 16 to 512 bytes. */
const classes = 6;

/** A slabbed record's size class: its bytes rounded up to a power of two, from 16. */
const classOf = (bytes: number): number => Math.max(0, 28 - Math.clz32(bytes - 1));

/** The typed array of each view's elements. */
export const arrayConstructors: { readonly [V in View]: { new(buffer: ArrayBufferLike, byteOffset: number, length: number): Views[V]; new(length: number): Views[V]; readonly BYTES_PER_ELEMENT: number } } = {
    f32: Float32Array, f64: Float64Array, i32: Int32Array, u32: Uint32Array, u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array,
};

/** The views a store reads through, and the cache of what it decoded or viewed, by handle. */
type Store = { words: Uint32Array; units: Uint16Array; readonly cache: Map<number, Cached> };

/** Views of the whole buffer, or the same ones while they cover `bytes`; `buffer` gives one covering them. */
const cover = (store: Store, buffer: (bytes: number) => ArrayBufferLike, bytes: number): void => {
    if (store.units.byteLength >= bytes) return;
    const latest = buffer(bytes);
    store.words = new Uint32Array(latest);
    store.units = new Uint16Array(latest);
};

const readOf = (store: Store, buffer: (bytes: number) => ArrayBufferLike) => (handle: number): string => {
    const word = handle << 1;
    cover(store, buffer, handle * 8 + 8);
    const { words } = store;
    const generation = words[word + 1];
    const cached = store.cache.get(handle);
    if (cached !== undefined && cached.generation === generation && cached.view === null) return cached.text;
    const bytes = words[word];
    cover(store, buffer, handle * 8 + 8 + bytes);
    const text = decode(store.units, (handle << 2) + 4, bytes >> 1);
    if (cached === undefined) store.cache.set(handle, { generation, text, view: null });
    else {
        cached.generation = generation;
        cached.text = text;
        cached.view = null;
    }
    return text;
};

/** A reader's view of an array record, made once per record and kept while its generation is the same. */
const viewOf = (store: Store, buffer: (bytes: number) => ArrayBufferLike) => (handle: number, element: View): TypedArray => {
    const word = handle << 1;
    cover(store, buffer, handle * 8 + 8);
    const generation = store.words[word + 1];
    const cached = store.cache.get(handle);
    if (cached !== undefined && cached.generation === generation && cached.view !== null && !(cached.view instanceof StructArray)) return cached.view;
    const bytes = store.words[word];
    cover(store, buffer, handle * 8 + 8 + bytes);
    const constructor = arrayConstructors[element];
    const view = new constructor(store.units.buffer, handle * 8 + 8, bytes / constructor.BYTES_PER_ELEMENT);
    if (cached === undefined) store.cache.set(handle, { generation, text: "", view });
    else {
        cached.generation = generation;
        cached.view = view;
    }
    return view;
};

/** A reader's array of structs over a record, made once per record and kept while its generation is the same. */
const structsOf = (store: Store, buffer: (bytes: number) => ArrayBufferLike) => (handle: number, items: LinearLayout): StructArray => {
    const word = handle << 1;
    cover(store, buffer, handle * 8 + 8);
    const generation = store.words[word + 1];
    const cached = store.cache.get(handle);
    if (cached !== undefined && cached.generation === generation && cached.view instanceof StructArray && cached.view.items === items) return cached.view;
    const bytes = store.words[word];
    cover(store, buffer, handle * 8 + 8 + bytes);
    const array = new StructArray(store.units.buffer, handle * 8 + 8, bytes / items.stride, items);
    if (cached === undefined) store.cache.set(handle, { generation, text: "", view: array });
    else {
        cached.generation = generation;
        cached.view = array;
    }
    return array;
};

const unwritten = (): never => {
    throw new Error("Strings and arrays of numbers are written on the world's thread only.");
};

/** A joined thread's store over `memory`: it reads records, and writes none. */
export const createRecordReader = (memory: WebAssembly.Memory): RecordStore => {
    const store: Store = { words: new Uint32Array(0), units: new Uint16Array(0), cache: new Map() };
    const buffer = (bytes: number): ArrayBufferLike => coveringBuffer(memory, bytes);
    return {
        writes: false,
        active: true,
        read: readOf(store, buffer),
        write: unwritten,
        view: viewOf(store, buffer),
        writeArray: unwritten,
        allocateStructs: unwritten,
        structs: structsOf(store, buffer),
        copy: unwritten,
        retire: unwritten,
        settle: () => {},
    };
};

/** The world's store over its arena, which only the world's thread writes. */
export const createRecords = (memory: Memory): RecordStore => {
    const store: Store = { words: new Uint32Array(0), units: new Uint16Array(0), cache: new Map() };
    // The world's thread grows the memory itself, so its buffer covers every record.
    const buffer = (): ArrayBufferLike => memory.memory.buffer;
    const read = readOf(store, buffer);
    /** By slab size class: freed handles, and the rest of the slab being carved. */
    const free: number[][] = Array.from({ length: classes }, () => []);
    const next = new Array<number>(classes).fill(0);
    const end = new Array<number>(classes).fill(0);
    let generation = 0;
    let pending: number[] = [];
    let previous: number[] = [];

    const allocate = (bytes: number): number => {
        if (bytes > slabbed) return memory.allocate(bytes) >> 3;
        const size = classOf(bytes);
        const reused = free[size].pop();
        if (reused !== undefined) return reused;
        if (next[size] === end[size]) {
            const slab = memory.allocate(slabBytes);
            next[size] = slab;
            end[size] = slab + slabBytes;
        }
        // Carved by its class's size, so any record of the class fits the slot once it's freed.
        const offset = next[size];
        next[size] += 16 << size;
        return offset >> 3;
    };

    /** A record of `bytes`, its words written and its bytes left to the caller. */
    const record = (bytes: number): number => {
        const total = recordBytes(bytes);
        const handle = allocate(total);
        cover(store, buffer, handle * 8 + total);
        generation = (generation + 1) >>> 0;
        store.words[handle << 1] = bytes;
        store.words[(handle << 1) + 1] = generation;
        return handle;
    };

    const release = (handle: number): void => {
        const bytes = recordBytes(store.words[handle << 1]);
        if (bytes > slabbed) memory.free(handle << 3, bytes);
        else free[classOf(bytes)].push(handle);
    };

    const view = (handle: number, element: View): TypedArray => {
        const constructor = arrayConstructors[element];
        return new constructor(buffer(), handle * 8 + 8, store.words[handle << 1] / constructor.BYTES_PER_ELEMENT);
    };

    return {
        writes: true,
        active: false,
        read,
        write: text => {
            const { length } = text;
            const handle = record(2 * length);
            const { units } = store;
            const start = (handle << 2) + 4;
            for (let i = 0; i < length; i++) units[start + i] = text.charCodeAt(i);
            return handle;
        },
        view,
        allocateStructs: (length, items) => record(length * items.stride),
        structs: (handle, items) => new StructArray(buffer(), handle * 8 + 8, store.words[handle << 1] / items.stride, items),
        writeArray: (values, element) => {
            const handle = record(values.length * arrayConstructors[element].BYTES_PER_ELEMENT);
            const target = view(handle, element);
            // A typed array or an array of numbers sets every element, converted as the target's type does.
            target.set(values);
            return handle;
        },
        copy: source => {
            if (source === 0) return 0;
            const bytes = store.words[source << 1];
            const handle = record(bytes);
            const start = source * 8 + 8;
            new Uint8Array(store.units.buffer).copyWithin(handle * 8 + 8, start, start + bytes);
            return handle;
        },
        retire: handle => {
            if (handle !== 0) pending.push(handle);
        },
        settle: () => {
            if (previous.length === 0 && pending.length === 0) return;
            for (let k = 0; k < previous.length; k++) release(previous[k]);
            previous.length = 0;
            const freed = previous;
            previous = pending;
            pending = freed;
        },
    };
};

/** What holds strings or arrays: a column of handles, its values on the world's thread, and its records. */
type Column = { readonly views: { readonly u32: Uint32Array }; readonly values: unknown[]; readonly strings: RecordStore | null };

/** A string column's value at `row`: as the world's thread holds it, or out of its record on another, `null` for 0. */
export const readString = (column: Column, row: number): unknown => {
    const value = column.values[row];
    if (value !== undefined) return value;
    const { strings } = column;
    if (strings === null) throw new Error("A string column has no records to read.");
    const handle = column.views.u32[row];
    return handle === 0 ? null : strings.read(handle);
};

/** Replaces a string column's value at `row`, and while records are kept, its record, letting the old one go. */
export const writeString = (column: Column, row: number, value: unknown): void => {
    const { strings } = column;
    if (strings === null || !strings.writes) throw new Error("A string is written on the world's thread only.");
    column.values[row] = value;
    if (!strings.active) return;
    const handles = column.views.u32;
    const old = handles[row];
    handles[row] = value === null ? 0 : strings.write(typeof value === "string" ? value : String(value));
    strings.retire(old);
};

/** What holds arrays of numbers: a column of handles, and its layout, which gives its elements' view. */
type ArrayColumn = Column & { readonly layout: Layout };

/** The view an array of numbers' elements are, from its layout; null for an array of structs. */
const elementOf = (column: ArrayColumn): View | null => column.layout.kind === "array" ? column.layout.element : "f64";

/** The layout of an array of structs' elements. */
const itemsOf = (column: ArrayColumn): LinearLayout => {
    if (column.layout.kind !== "array") throw new Error("A column of arrays has an array's layout.");
    return column.layout.items;
};

/**
 * An array column's value at `row`: the typed array the world's thread holds, or on another a view of its record,
 * `null` for 0. Valid during the system reading it.
 */
export const readArray = (column: ArrayColumn, row: number): unknown => {
    const value = column.values[row];
    if (value !== undefined) return value;
    const { strings } = column;
    if (strings === null) throw new Error("An array column has no records to read.");
    const handle = column.views.u32[row];
    if (handle === 0) return null;
    const element = elementOf(column);
    return element === null ? strings.structs(handle, itemsOf(column)) : strings.view(handle, element);
};

/** Whether a value is array-like: a typed array or an array. */
const isArrayLike = (value: unknown): value is ArrayLike<number> => typeof value === "object" && value !== null && typeof Reflect.get(value, "length") === "number";

/** An array of numbers as given, converted to a typed array of `element`'s, held by the world's thread alone. */
export const ownArray = (value: ArrayLike<number>, element: View): TypedArray => {
    const constructor = arrayConstructors[element];
    const array = new constructor(value.length);
    array.set(value);
    return array;
};

/**
 * Replaces an array column's value at `row` with a copy of `value`: written into the elements it has where the length
 * is the same, else a new record and the typed array over it, letting the old record go; without shared memory, a
 * typed array of its own.
 */
export const writeArray = (column: ArrayColumn, row: number, value: unknown): void => {
    const { strings } = column;
    if (strings !== null && !strings.writes) throw new Error("An array of numbers is written on the world's thread only.");
    const old = column.values[row];
    if (value === null || !isArrayLike(value)) {
        if (value !== null) throw new Error(`An array of numbers is written an array, not ${typeof value}.`);
        column.values[row] = null;
        if (strings === null) return;
        strings.retire(column.views.u32[row]);
        column.views.u32[row] = 0;
        return;
    }
    if (old instanceof StructArray && old.length === value.length) {
        if (!Object.is(old, value)) setStructs(old, value);
        return;
    }
    if (old !== null && old !== undefined && isArrayLike(old) && old.length === value.length && ArrayBuffer.isView(old)) {
        if (old !== value) Reflect.apply(Reflect.get(old, "set"), old, [value]);
        return;
    }
    // Kernels index elements with 32-bit integers.
    if (value.length >= 2 ** 31) throw new Error(`An array of numbers holds fewer than 2^31 elements, not ${value.length}.`);
    const element = elementOf(column);
    if (element === null) {
        const items = itemsOf(column);
        let array: StructArray;
        if (strings === null) array = new StructArray(new ArrayBuffer(value.length * items.stride), 0, value.length, items);
        else {
            const previous = column.views.u32[row];
            const handle = strings.allocateStructs(value.length, items);
            column.views.u32[row] = handle;
            array = strings.structs(handle, items);
            strings.retire(previous);
        }
        setStructs(array, value);
        column.values[row] = array;
        return;
    }
    if (strings === null) {
        column.values[row] = ownArray(value, element);
        return;
    }
    const handles = column.views.u32;
    const previous = handles[row];
    const handle = strings.writeArray(value, element);
    handles[row] = handle;
    column.values[row] = strings.view(handle, element);
    strings.retire(previous);
};

/** A copy of an array of numbers' typed array or of an array of structs as an array, of plain objects, `null` as it is: what a value outside a system is. */
export const copyArray = (value: unknown): unknown => value instanceof StructArray ? value.toArray() : ArrayBuffer.isView(value) && isArrayLike(value) ? Array.from(value) : value;

/** Archetypes as records are kept for them: their storages, each row's value and handle. */
type Held = { readonly count: number; readonly storages: readonly (Column & { readonly layout: Layout })[] };

/** Starts keeping strings' records, once a thread may read them: one for each value the world holds now. */
export const keepRecords = (strings: RecordStore, archetypes: readonly Held[]): void => {
    if (strings.active) return;
    strings.active = true;
    for (const archetype of archetypes) {
        for (const storage of archetype.storages) {
            if (storage.layout.kind !== "string") continue;
            const handles = storage.views.u32;
            for (let row = 0; row < archetype.count; row++) {
                const value = storage.values[row];
                handles[row] = value === null || value === undefined ? 0 : strings.write(typeof value === "string" ? value : String(value));
            }
        }
    }
};

/** Stops keeping strings' records, once no thread reads them: every one is let go. */
export const dropRecords = (strings: RecordStore, archetypes: readonly Held[]): void => {
    if (!strings.active) return;
    strings.active = false;
    for (const archetype of archetypes) {
        for (const storage of archetype.storages) {
            if (storage.layout.kind !== "string") continue;
            const handles = storage.views.u32;
            for (let row = 0; row < archetype.count; row++) {
                strings.retire(handles[row]);
                handles[row] = 0;
            }
        }
    }
};

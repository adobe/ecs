// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Storage } from './archetype.js';
import { copyArray, readArray, readString, writeArray, writeString } from './records.js';

/** Where a value is: a storage, or a joined thread's view of one. */
export type Cell = Pick<Storage, "layout" | "views" | "values" | "strings">;

/** A component value, copied out of linear storage; an array of numbers as a view of its elements. */
export const readCell = (storage: Cell, row: number): unknown => {
    const { layout } = storage;
    switch (layout.kind) {
        case "linear": return layout.read(storage.views, row);
        case "string": return readString(storage, row);
        case "array": return readArray(storage, row);
        case "object": return storage.values[row];
        default: return layout.value;
    }
};

/** Replaces a component value. Doesn't touch ticks. */
export const writeCell = (storage: Cell, row: number, value: unknown): void => {
    const { layout } = storage;
    if (layout.kind === "linear") layout.write(storage.views, row, value);
    else if (layout.kind === "string") writeString(storage, row, value);
    else if (layout.kind === "array") writeArray(storage, row, value);
    else if (layout.kind === "object") storage.values[row] = value;
};

/** A component value as `readCell` reads it, but an array of numbers as a copy, an array, which outlives the system. */
export const readDetached = (storage: Cell, row: number): unknown =>
    storage.layout.kind === "array" ? copyArray(readArray(storage, row)) : readCell(storage, row);

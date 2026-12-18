// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { F32 } from "../interface/math/index.js";
import { workers } from "../interface/resources/workers.js";
import { System } from "../interface/system/system.js";
import type { World } from "../interface/world/world.js";
import { createWorld, join } from "../implementation/index.js";
import type { Benchmark } from "./benchmark.js";
import { fastest } from "./suite.js";

// Benchmarks of arrays of numbers, which live in records in shared memory that every thread reads, against the same
// numbers held as an object of the world's thread, as every variable-length array is but arrays of numbers.

const samples = Symbol("numberArrays/samples");
const boxed = Symbol("numberArrays/boxed");
declare module "@adobe/ecs" {
    export interface Components {
        [samples]: { type: readonly F32[] };
        [boxed]: { type: { readonly samples: readonly number[] } };
    }
}

const rows = 10_000;
/** Elements a row holds: a short curve, as of an animation or a mesh's weights. */
const length = 16;

const valuesOf = (row: number): number[] => Array.from({ length }, (_, i) => row + i / length);

const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) commands.spawn([samples, boxed])({ [samples]: valuesOf(i), [boxed]: { samples: valuesOf(i) } });
});

let total = 0;

const readArray = System.create({ readonly: true, components: { with: [samples] } }, row => {
    const values = row[samples];
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    total += sum;
});
const readBoxed = System.create({ readonly: true, components: { with: [boxed] } }, row => {
    const values = row[boxed].samples;
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    total += sum;
});
/** Scales every element in place, which marks the row changed once. */
const scaleInPlace = System.create({ components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 0.5 + 1;
});
/** The same scale, replacing the value whole. */
const scaleWhole = System.create({ components: { with: [samples] } }, row => {
    row[samples] = row[samples].map(value => value * 0.5 + 1);
});
/** The same scale of the numbers held as an object, replaced whole, as an object is. */
const scaleBoxed = System.create({ components: { with: [boxed] } }, row => {
    row[boxed] = { samples: row[boxed].samples.map(value => value * 0.5 + 1) };
});

/** A seeded world, with a joined thread on this one when `shared`, which keeps records of its arrays. */
const seeded = async (shared = false): Promise<{ readonly world: World; readonly remote: World | null; readonly dispose: () => Promise<void> }> => {
    const world = createWorld({ [workers]: 0 });
    let remote: World | null = null;
    if (shared) {
        const channel = new MessageChannel();
        const sharing = world.share(channel.port1);
        remote = await join(channel.port2, { threads: [] });
        await sharing;
    }
    await world.run(seed, { count: rows });
    return {
        world,
        remote,
        dispose: async () => {
            await remote?.dispose();
            await world.dispose();
        },
    };
};

const check = (condition: boolean, message: string): void => {
    if (!condition) throw new Error(message);
};

/** The fastest run of `system` over the seeded rows, on the joined thread when `on` says so. */
const measure = async (system: System, name: string, shared: boolean, on: "world" | "joined" = "world"): Promise<number> => {
    const { world, remote, dispose } = await seeded(shared);
    const runner = on === "joined" && remote !== null ? remote : world;
    const best = await fastest(() => runner.run(system));
    total = 0;
    await runner.run(readArray);
    check(Number.isFinite(total) && total > 0, `${name}: wrong values`);
    await dispose();
    return best;
};

export const numberArrayBenchmarks: readonly Benchmark[] = [
    {
        name: "array read 10K",
        operation: "A main-thread system summing 16 f32s of every row, as one sampling a curve per entity does: its typed array, the value the world's thread holds.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 64, basis: "A row's 16 4-byte elements." },
        run: () => measure(readArray, "array read 10K", false),
    },
    {
        name: "object array read 10K",
        operation: "The same numbers held in an array of an object of the world's thread, read the same way, as every variable-length array but an array of numbers is held.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 128, basis: "A row's 16 8-byte numbers." },
        run: () => measure(readBoxed, "object array read 10K", false),
    },
    {
        name: "array read 10K joined",
        operation: "The same sums on a joined thread, reading each row's record in shared memory, which an object of the world's thread can't be read from.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 68, basis: "A row's 4-byte handle and its 16 4-byte elements." },
        run: () => measure(readArray, "array read 10K joined", true, "joined"),
    },
    {
        name: "array write in place 10K",
        operation: "A main-thread system scaling the 16 elements of every row in place, marking each row changed once.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte elements, read and written." },
        run: () => measure(scaleInPlace, "array write in place 10K", false),
    },
    {
        name: "array write in place 10K joined",
        operation: "The same while a joined thread may read arrays, so each row's elements are its record's.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte elements, read and written." },
        run: () => measure(scaleInPlace, "array write in place 10K joined", true),
    },
    {
        name: "array replace 10K",
        operation: "The same scale written as a new array for every row, `row[samples] = row[samples].map(...)`, copied into the elements it has.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 192, basis: "A new array of 16 8-byte numbers, copied into the row's 16 4-byte elements." },
        run: () => measure(scaleWhole, "array replace 10K", false),
    },
    {
        name: "object array replace 10K",
        operation: "The same scale written as a new object holding a new array for every row, as an object is replaced.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A new array of 16 8-byte numbers." },
        run: () => measure(scaleBoxed, "object array replace 10K", false),
    },
];

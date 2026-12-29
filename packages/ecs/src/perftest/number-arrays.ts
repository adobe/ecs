// © 2026 Adobe. MIT License. See /LICENSE for details.
import { workers } from "../interface/resources/workers.js";
// Vec3 from the package, as an app imports it with System, so the build reads its arithmetic per number.
import { System, Vec3, type F32 } from "../index.js";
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
    for (let i = 0; i < input.count; i++) commands.spawn([samples, boxed, sums])({ [samples]: valuesOf(i), [boxed]: { samples: valuesOf(i) }, [sums]: 0 });
});

let total = 0;

/** Arrays of structs: each row's 16 points, and the same points held as an object. */
const trail = Symbol("numberArrays/trail");
const boxedTrail = Symbol("numberArrays/boxedTrail");
declare module "@adobe/ecs" {
    export interface Components {
        [trail]: { type: readonly Vec3[] };
        [boxedTrail]: { type: { readonly points: readonly Vec3[] } };
    }
}

const pointsOf = (row: number): Vec3[] => Array.from({ length }, (_, i): Vec3 => [row, i, row + i / length]);

const seedTrails = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) commands.spawn([trail, boxedTrail])({ [trail]: pointsOf(i), [boxedTrail]: { points: pointsOf(i) } });
});

/** Lowers each point's z in place, one leaf at a time: as a kernel, and as written. */
const lowerKernel = System.create({ kernel: true, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i][2] = points[i][2] * 0.5 + 1;
});
const lowerWritten = System.create({ kernel: false, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i][2] = points[i][2] * 0.5 + 1;
});
/** The same, replacing the array whole. */
const lowerWhole = System.create({ kernel: false, components: { with: [trail] } }, row => {
    row[trail] = row[trail].map((point): Vec3 => [point[0], point[1], point[2] * 0.5 + 1]);
});
/** The same, replaced whole by a map as a kernel. */
const lowerWholeKernel = System.create({ kernel: true, components: { with: [trail] } }, row => {
    row[trail] = row[trail].map((point): Vec3 => [point[0], point[1], point[2] * 0.5 + 1]);
});
/** Each point scaled as a Vec3, `points[i] = Vec3.scale(points[i], 0.5)`: as a kernel, and as written. */
const scalePointsKernel = System.create({ kernel: true, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i] = Vec3.scale(points[i], 0.5);
});
const scalePointsWritten = System.create({ kernel: false, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i] = Vec3.scale(points[i], 0.5);
});
/** The same points held as an object, replaced whole, as an object is. */
const lowerBoxed = System.create({ kernel: false, components: { with: [boxedTrail] } }, row => {
    row[boxedTrail] = { points: row[boxedTrail].points.map((point): Vec3 => [point[0], point[1], point[2] * 0.5 + 1]) };
});

/** The fastest run of `system` over 10K rows of trails, its kernels in WASM unless `wasm` is false. */
const measureTrails = async (system: System, wasm = true): Promise<number> => {
    const world = createWorld({ [workers]: 0 }, { wasm });
    await world.run(seedTrails, { count: rows });
    const best = await fastest(() => world.run(system));
    await world.dispose();
    return best;
};

/** A sum a kernel writes per row, so its reads are kept. */
const sums = Symbol("numberArrays/sums");
declare module "@adobe/ecs" {
    export interface Components {
        [sums]: { type: number };
    }
}

/** Sums each row's elements into `sums`: as a kernel, in WASM or JS, and as written. */
const sumKernel = System.create({ kernel: true, components: { with: [samples, sums] } }, row => {
    const values = row[samples];
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    row[sums] = sum;
});
const sumWritten = System.create({ kernel: false, components: { with: [samples, sums] } }, row => {
    const values = row[samples];
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    row[sums] = sum;
});
/** Scales each element in place: as a kernel and as written. */
const scaleKernel = System.create({ kernel: true, components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 0.5 + 1;
});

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
const scaleInPlace = System.create({ kernel: false, components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 0.5 + 1;
});
/** The same scale, replacing the value whole. */
const scaleWhole = System.create({ kernel: false, components: { with: [samples] } }, row => {
    row[samples] = row[samples].map(value => value * 0.5 + 1);
});
/** The same, as a kernel. */
const scaleWholeKernel = System.create({ kernel: true, components: { with: [samples] } }, row => {
    row[samples] = row[samples].map(value => value * 0.5 + 1);
});
/** The same scale of the numbers held as an object, replaced whole, as an object is. */
const scaleBoxed = System.create({ kernel: false, components: { with: [boxed] } }, row => {
    row[boxed] = { samples: row[boxed].samples.map(value => value * 0.5 + 1) };
});

/** A seeded world, with a joined thread on this one when `shared`; its kernels in WASM unless `wasm` is false. */
const seeded = async (shared = false, wasm = true, count = rows, pooled = 0): Promise<{ readonly world: World; readonly remote: World | null; readonly dispose: () => Promise<void> }> => {
    const world = createWorld({ [workers]: pooled }, { wasm });
    let remote: World | null = null;
    if (shared) {
        const channel = new MessageChannel();
        const sharing = world.share(channel.port1);
        remote = await join(channel.port2, { threads: [] });
        await sharing;
    }
    await world.run(seed, { count });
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
const measure = async (system: System, name: string, shared: boolean, on: "world" | "joined" = "world", wasm = true): Promise<number> => {
    const { world, remote, dispose } = await seeded(shared, wasm);
    const runner = on === "joined" && remote !== null ? remote : world;
    const best = await fastest(() => runner.run(system));
    total = 0;
    await runner.run(readArray);
    check(Number.isFinite(total) && total > 0, `${name}: wrong values`);
    await dispose();
    return best;
};

/** Rows enough for every worker, and the workers. */
const manyRows = 100_000;
const threads = 7;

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
        name: "array sum kernel 10K",
        operation: "A kernel summing each row's 16 f32s into a number, in WASM, reading the elements of each row's record without a check, its loop bounded by the length.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 76, basis: "A row's 4-byte handle, its 16 4-byte elements and its 8-byte sum." },
        run: () => measure(sumKernel, "array sum kernel 10K", false),
    },
    {
        name: "array sum kernel 10K js",
        operation: "The same kernel as JS, as it runs where WASM can't: each row's typed array, indexed directly.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 72, basis: "A row's 16 4-byte elements and its 8-byte sum." },
        run: () => measure(sumKernel, "array sum kernel 10K js", false, "world", false),
    },
    {
        name: "array sum as written 10K",
        operation: "The same body as written, `kernel: false`, through the row's accessors, as `array sum kernel 10K` measures against.",
        per: "rows",
        n: rows,
        typical: [100, 100_000],
        best: { bytes: 72, basis: "A row's 16 4-byte elements and its 8-byte sum." },
        run: () => measure(sumWritten, "array sum as written 10K", false),
    },
    {
        name: "array write in place kernel 10K",
        operation: "`array write in place 10K` as a kernel, in WASM: each row's elements scaled in its record, the row stamped changed once.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte elements, read and written." },
        run: () => measure(scaleKernel, "array write in place kernel 10K", false),
    },
    {
        name: "array write in place kernel 10K js",
        operation: "The same kernel as JS.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte elements, read and written." },
        run: () => measure(scaleKernel, "array write in place kernel 10K js", false, "world", false),
    },
    {
        name: "array write in place kernel 100K workers",
        operation: "`array write in place kernel 10K` over 100K rows, claimed in pieces by seven workers.",
        per: "rows",
        n: manyRows,
        typical: [1000, 100_000],
        best: { bytes: 128, basis: "A row's 16 4-byte elements, read and written.", on: "threads" },
        run: async () => {
            const { world, dispose } = await seeded(false, true, manyRows, threads);
            const best = await fastest(() => world.run(scaleKernel));
            await dispose();
            return best;
        },
    },
    {
        name: "struct array leaf write 10K",
        operation: "A main-thread system lowering the z of each of 16 Vec3s of every row in place, `points[i][2] = …`, as written: the build rewrites each member at an index to its leaf's view.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte z leaves, read and written." },
        run: () => measureTrails(lowerWritten),
    },
    {
        name: "struct array leaf write kernel 10K",
        operation: "The same as a kernel, in WASM: one load and one store of each z, at its offset in its element.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte z leaves, read and written." },
        run: () => measureTrails(lowerKernel),
    },
    {
        name: "struct array leaf write kernel 10K js",
        operation: "The same kernel as JS: each leaf's view of the row's array, indexed directly.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "A row's 16 4-byte z leaves, read and written." },
        run: () => measureTrails(lowerKernel, false),
    },
    {
        name: "struct array replace 10K",
        operation: "The same lowering, giving the array a whole new value, `row[trail] = row[trail].map(…)`: the build fuses it into one loop reading each point's leaves and storing the new ones in place.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(lowerWhole),
    },
    {
        name: "struct array replace kernel 10K",
        operation: "The same map replacing the array whole, as a kernel, in WASM: a loop loading and storing each leaf in place.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(lowerWholeKernel),
    },
    {
        name: "struct array replace kernel 10K js",
        operation: "The same kernel as JS.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(lowerWholeKernel, false),
    },
    {
        name: "struct array Vec3 write 10K",
        operation: "Each of a row's 16 points scaled as a Vec3, `points[i] = Vec3.scale(points[i], 0.5)`, as written: the build stores each number of the product as its leaf, making no array.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(scalePointsWritten),
    },
    {
        name: "struct array Vec3 write kernel 10K",
        operation: "The same as a kernel, in WASM: the point's leaves loaded into locals, scaled, and stored.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(scalePointsKernel),
    },
    {
        name: "struct array Vec3 write kernel 10K js",
        operation: "The same kernel as JS.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "The row's 16 12-byte elements, read and written in place." },
        run: () => measureTrails(scalePointsKernel, false),
    },
    {
        name: "object struct array replace 10K",
        operation: "The same lowering of points held as an object, replaced whole, as an array of anything else is.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 384, basis: "16 new 3-number arrays of 8-byte numbers." },
        run: () => measureTrails(lowerBoxed),
    },
    {
        name: "array replace 10K",
        operation: "The same scale written as a new array for every row, `row[samples] = row[samples].map(...)`: the build fuses it into one loop over the typed array, in place.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "The row's 16 4-byte elements, read and written in place." },
        run: () => measure(scaleWhole, "array replace 10K", false),
    },
    {
        name: "array replace kernel 10K",
        operation: "The same map replacing the array whole, as a kernel, in WASM: a loop over its elements in place.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "The row's 16 4-byte elements, read and written in place." },
        run: () => measure(scaleWholeKernel, "array replace kernel 10K", false),
    },
    {
        name: "array replace kernel 10K js",
        operation: "The same kernel as JS.",
        per: "rows",
        n: rows,
        typical: [1, 10_000],
        best: { bytes: 128, basis: "The row's 16 4-byte elements, read and written in place." },
        run: () => measure(scaleWholeKernel, "array replace kernel 10K js", false, "world", false),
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

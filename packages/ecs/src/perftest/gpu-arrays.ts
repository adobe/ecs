// © 2026 Adobe. MIT License. See /LICENSE for details.
import { gpuDevice } from "../interface/resources/gpu-device.js";
import { workers } from "../interface/resources/workers.js";
// Vec3 from the package, as an app imports it with System.
import { System, Vec3 } from "../index.js";
import { createWorld } from "../implementation/world/create.js";
import type { Benchmark } from "./benchmark.js";

// Each of 10K entities' 16 points: moved by a GPU kernel, by the same kernel in WASM, uploaded after a CPU write, and
// read back after a GPU write.

const trail = Symbol("gpuArrays/trail");
declare module "@adobe/ecs" {
    export interface Components {
        [trail]: { type: readonly Vec3[] };
    }
}

const rows = 10_000;
const length = 16;
const seed = System.create({}, ({ commands }) => {
    for (let i = 0; i < rows; i++) commands.spawn([trail])({ [trail]: Array.from({ length }, (_, k): Vec3 => [i, k, 0]) });
});
const driftGpu = System.create({ kernel: "gpu", components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i] = Vec3.add(points[i], [0, 0, 0.5]);
});
const driftCpu = System.create({ kernel: true, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i] = Vec3.add(points[i], [0, 0, 0.5]);
});
/** A CPU kernel writing every point, which the next GPU run uploads. */
const touch = System.create({ kernel: true, components: { with: [trail] }, before: [driftGpu] }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i][0] = points[i][0] + 1;
});
const uploadFrame = System.create({ systems: [touch, driftGpu] });
/** A CPU system reading one point a row after the GPU wrote them: the read back of every row's points. */
let sum = 0;
const readOne = System.create({ readonly: true, components: { with: [trail] } }, row => { sum += row[trail][0]?.[2] ?? 0; });
const readbackFrame = System.create({ systems: [driftGpu, readOne] });

const pointBytes = length * 12;

/** Timed per run by `timed`, which waits for the GPU. */
export const gpuArrayBenchmarks = (device: GPUDevice, timed: (run: () => Promise<unknown>) => Promise<number>): readonly Benchmark[] => {
    const measure = (system: System, onGpu: boolean) => async (): Promise<number> => {
        const world = createWorld({ [workers]: 0, ...onGpu ? { [gpuDevice]: device } : {} });
        try {
            await world.run(seed);
            await world.run(system);
            return await timed(() => world.run(system));
        }
        finally {
            await world.dispose();
        }
    };
    return [{
        name: "gpu array Vec3 write 10K",
        operation: "A GPU kernel adding a Vec3 to each of every row's 16 points, `points[i] = Vec3.add(points[i], d)`, in place in the GPU heap's pool of 10K rows' arrays.",
        per: "rows",
        n: rows,
        typical: [1_000, 10_000],
        best: { bytes: 2 * pointBytes, basis: "A row's 16 12-byte points, read and written.", on: "gpu" },
        run: measure(driftGpu, true),
    }, {
        name: "gpu array Vec3 write 10K wasm",
        operation: "The same kernel in WASM on the main thread, in a world without a GPU.",
        per: "rows",
        n: rows,
        typical: [1_000, 10_000],
        best: { bytes: 2 * pointBytes, basis: "A row's 16 12-byte points, read and written." },
        run: measure(driftGpu, false),
    }, {
        name: "gpu array upload 10K",
        operation: "A CPU kernel writing every row's 16 points, then the GPU kernel, whose run uploads every row's array into the pool first.",
        per: "rows",
        n: rows,
        typical: [1_000, 10_000],
        best: { bytes: 4 * pointBytes, basis: "The CPU kernel reads and writes a row's points, the upload writes them, and the GPU kernel reads and writes them.", on: "gpu" },
        run: measure(uploadFrame, true),
    }, {
        name: "gpu array readback 10K",
        operation: "The GPU kernel, then a CPU system reading each row's first point, which reads every row's array back from the pool first.",
        per: "rows",
        n: rows,
        typical: [1_000, 10_000],
        best: { bytes: 3 * pointBytes, basis: "The GPU kernel reads and writes a row's points, and the read back copies them.", on: "gpu" },
        run: measure(readbackFrame, true),
    }, {
        name: "gpu array Vec3 write 10K cpu kernel",
        operation: "The same update as a CPU kernel, `kernel: true`, in WASM.",
        per: "rows",
        n: rows,
        typical: [1_000, 10_000],
        best: { bytes: 2 * pointBytes, basis: "A row's 16 12-byte points, read and written." },
        run: measure(driftCpu, true),
    }];
};

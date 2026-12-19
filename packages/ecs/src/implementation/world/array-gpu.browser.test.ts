// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { gpuDevice } from "../../interface/resources/gpu-device.js";
import { workers } from "../../interface/resources/workers.js";
import { Query } from "../../interface/query/query-type.js";
import { System, Vec3, type F32, type U8 } from "../../index.js";
import { createWorld } from "./create.js";
import { gpu } from "./gpu.test-helper.js";
import { readEach, readResource, select } from "./reads.test-helper.js";

const samples = Symbol("arrayGpuTest/samples");
const bodies = Symbol("arrayGpuTest/bodies");
const order = Symbol("arrayGpuTest/order");
const route = Symbol("arrayGpuTest/route");
const changes = Symbol("arrayGpuTest/changes");
const weights = Symbol("arrayGpuTest/weights");

type Body = { readonly position: Vec3; readonly mass: F32; readonly resting: boolean };

declare module "@adobe/ecs" {
    interface Components {
        [samples]: { type: readonly F32[] };
        [bodies]: { type: readonly Body[] };
        [order]: { type: F32 };
    }
    interface Resources {
        [route]: { type: readonly Vec3[]; default: [] };
        [changes]: { type: number; default: 0 };
        [weights]: { type: readonly U8[]; default: [] };
    }
}

const bodyOf = (i: number, k: number): Body => ({ position: [i, k, i + k], mass: k + 0.5, resting: k % 2 === 0 });

const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) {
        commands.spawn([samples, bodies, order])({ [samples]: Array.from({ length: i + 1 }, (_, k) => k + i), [bodies]: [bodyOf(i, 0), bodyOf(i, 1), bodyOf(i, 2)], [order]: i });
    }
});

/** Scales each number in place, and writes one past the end, dropped. */
const scale = System.create({ kernel: "gpu", components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 2 + i;
    values[values.length] = 9;
});

/** Writes members, a Vec3 whole and a boolean, and one member at the row's order, past the end for the later rows. */
const settle = System.create({ kernel: "gpu", components: { with: [bodies, order] } }, row => {
    const values = row[bodies];
    for (let i = 0; i < values.length; i++) {
        values[i].mass = values[i].mass * 2;
        values[i].position = Vec3.add(values[i].position, [1, 0, 0]);
        values[i].resting = !values[i].resting;
    }
    values[row[order]].mass = 100;
});

/** Replaces each row's bodies whole by a map of themselves. */
const remap = System.create({ kernel: "gpu", components: { with: [bodies] } }, row => {
    row[bodies] = row[bodies].map(p => ({ position: Vec3.scale(p.position, 2), mass: p.mass + 1, resting: p.resting }));
});

/** Reads a resource's array of structs, and writes one of its members. */
const follow = System.create({ kernel: "gpu", components: { with: [order] } }, (row, { resources }) => {
    const path = resources[route];
    row[order] = path[1][2] + path.length;
    path[0][1] = 5;
});

/** Reads a resource's array of numbers in a loop. */
const tally = System.create({ kernel: "gpu", components: { with: [order] } }, (row, { resources }) => {
    const values = resources[weights];
    let total = 0;
    for (let i = 0; i < values.length; i++) total += values[i];
    row[order] = total + row[order];
});

/** Writes two of a resource's numbers in place, the same from every row, and one past the end, dropped. */
const reweigh = System.create({ kernel: "gpu", components: { with: [order] } }, (_row, { resources }) => {
    const values = resources[weights];
    values[1] = values[0] + 250;
    values[2] = 7;
    values[values.length] = 9;
});

const countChanged = System.create({ components: { with: [bodies], changed: [bodies] } }, (_row, { resources }) => {
    resources[changes] = resources[changes] + 1;
});

/** What a CPU system reads after the GPU wrote: each row's total mass. */
const masses: number[] = [];
const weigh = System.create({ readonly: true, components: { with: [bodies] } }, row => {
    let total = 0;
    for (const body of row[bodies]) total += body.mass;
    masses.push(total);
});

const device = async (): Promise<GPUDevice> => {
    const adapter = await navigator.gpu.requestAdapter();
    if (adapter === null) throw new Error("No WebGPU adapter.");
    return adapter.requestDevice();
};

/** What the kernels leave, run on the GPU or on the CPU. */
const outcome = async (onGpu: boolean) => {
    const world = createWorld({ [workers]: 0, [route]: [[1, 2, 3], [4, 5, 6]], [weights]: [3, 4, 200], ...onGpu ? { [gpuDevice]: await device() } : {} });
    await world.run(seed, { count: 4 });
    const entities = await select(world, Query.create({ with: [order] }), { order: { [order]: true } });
    await world.run(countChanged);
    await world.run(scale);
    await world.run(settle);
    await world.run(countChanged);
    const changed = await readResource(world, changes);
    masses.length = 0;
    await world.run(weigh);
    const weighed = [...masses];
    await world.run(remap);
    await world.run(settle);
    const result = {
        samples: await readEach(world, entities, samples),
        bodies: await readEach(world, entities, bodies),
        changed,
        weighed,
    };
    await world.run(follow);
    const followed = { orders: await readEach(world, entities, order), route: await readResource(world, route) };
    await world.run(tally);
    await world.run(reweigh);
    const tallied = { talliedOrders: await readEach(world, entities, order), weights: await readResource(world, weights) };
    // The GPU records its kernels' dispatches keep: none on the CPU.
    const records = (await world.tables()).gpu;
    await world.dispose();
    return { ...result, ...followed, ...tallied, records };
};

describe("arrays on the GPU", () => {
    it.runIf(gpu)("are read and written by GPU kernels as by CPU ones, in components and resources, of numbers and of structs, writes past the end dropped, read back for the CPU and marked changed", async () => {
        const onGpu = await outcome(true);
        const onCpu = await outcome(false);
        expect(onGpu.records).toBeGreaterThan(0);
        expect({ ...onGpu, records: 0 }).toEqual({ ...onCpu, records: 0 });
        // Row 1's numbers [1, 2] doubled plus their index; its bodies settled, mass 100 at body 1, then remapped and settled again.
        expect(onGpu.samples[1]).toEqual([2, 5]);
        expect(onGpu.changed).toBe(4 + 4);
        expect(onGpu.weighed[0]).toBe(100 + 3 + 5);
        expect(onGpu.route).toEqual([[1, 5, 3], [4, 5, 6]]);
        expect(onGpu.orders).toEqual([8, 8, 8, 8]);
        // 3 + 4 + 200 added to each order; 3 + 250 stored in a byte; the write past the end dropped.
        expect(onGpu.talliedOrders).toEqual([215, 215, 215, 215]);
        expect(onGpu.weights).toEqual([3, 253, 7]);
    });
});

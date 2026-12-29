// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, gpuDevice, System, Vec3, workers, type F32 } from "../../index.js";
import { createWorld } from "./create.js";
import { base, none, scaled, score, total, world } from "./fallbacks.test-helper.js";
import { gpu } from "./gpu.test-helper.js";

const parent = Symbol("fallbacksGpuTest/parent");
const points = Symbol("fallbacksGpuTest/points");
const order = Symbol("fallbacksGpuTest/order");
declare module "@adobe/ecs" {
    interface Components {
        [parent]: { type: Entity; reference: "owner" };
        [points]: { type: readonly Vec3[] };
        [order]: { type: F32 };
    }
}

const seed = System.create(({ commands }) => {
    let last = Entity.none;
    for (let i = 0; i < 12; i++) {
        const placed = commands.spawn([world, base, score, order, points])({
            [world]: { position: [0, 0, 0], scale: 0 }, [base]: { position: [i, i, i], scale: i }, [score]: i, [order]: i, [points]: [[i, 1, 2], [3, 4, i]],
        });
        if (i % 4 !== 0) commands.add(placed, parent, last);
        last = placed;
    }
});

const above = System.create({ kernel: "gpu", components: { with: [world, base, score, order] }, up: { through: parent } }, (row, { up }) => {
    const theirs = up?.[world] ?? none;
    const own = row[base] ?? none;
    row[world] = { position: Vec3.add(theirs.position, own.position), scale: theirs.scale + 1 };
    row[score] = scaled(row[order]) + scaled(row[order], up?.[score] ?? 100) + total();
});
const aboveAsWritten = System.create({ kernel: false, components: { with: [world, base, score, order] }, up: { through: parent } }, (row, { up }) => {
    const theirs = up?.[world] ?? none;
    const own = row[base] ?? none;
    row[world] = { position: Vec3.add(theirs.position, own.position), scale: theirs.scale + 1 };
    row[score] = scaled(row[order]) + scaled(row[order], up?.[score] ?? 100) + total();
});
const pick = System.create({ kernel: "gpu", components: { with: [world, score, order, points] } }, row => {
    const point = row[points][row[order] / 2] ?? none.position;
    row[world] = { position: [point[0], point[1], point[2]], scale: (row[points][row[order] - 1] ?? [8, 8, 8])[0] };
});
const pickAsWritten = System.create({ kernel: false, components: { with: [world, score, order, points] } }, row => {
    const point = row[points][row[order] / 2] ?? none.position;
    row[world] = { position: [point[0], point[1], point[2]], scale: (row[points][row[order] - 1] ?? [8, 8, 8])[0] };
});

let rows: (readonly number[])[] = [];
const read = System.create({ readonly: true, components: { with: [world, score, order] } }, row => { rows.push([row[order], row[score], ...row[world].position, row[world].scale]); });

const after = async (system: typeof above, device: GPUDevice | null) => {
    await using ecs = createWorld({ [workers]: 0, [gpuDevice]: device });
    await ecs.run(seed);
    await ecs.run(system);
    rows = [];
    await ecs.run(read);
    return rows.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
};

describe("fallbacks and defaults in GPU kernels", () => {
    it.runIf(gpu).each([["the parent's, and helpers' parameters", above, aboveAsWritten], ["an array's element", pick, pickAsWritten]] as const)("give for %s what the body as written does", async (_, shaded, written) => {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter === null) throw new Error("No WebGPU adapter.");
        const expected = await after(written, null);
        expect(await after(shaded, await adapter.requestDevice())).toEqual(expected);
        expect(await after(shaded, null)).toEqual(expected);
    });
});

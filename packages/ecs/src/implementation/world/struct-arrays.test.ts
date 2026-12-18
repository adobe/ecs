// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Entity } from "../../interface/entity/entity.js";
import type { F32, Vec3 } from "../../interface/math/index.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld, join } from "./create.js";
import { readEach, readResource, select } from "./reads.test-helper.js";

const bodies = Symbol();
const order = Symbol();
const flags = Symbol();
const route = Symbol();
const changes = Symbol();

type Body = { readonly position: Vec3; readonly mass: F32; readonly resting: boolean };

declare module "@adobe/ecs" {
    export interface Components {
        [bodies]: { type: readonly Body[] };
        [order]: { type: number };
        [flags]: { type: readonly boolean[] | null };
    }
    export interface Resources {
        [route]: { type: readonly Vec3[]; default: [] };
        [changes]: { type: number; default: 0 };
    }
}

const bodyOf = (i: number, k: number): Body => ({ position: [i, k, i + k], mass: k + 0.5, resting: k % 2 === 0 });

const spawn = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) {
        commands.spawn([bodies, order, flags])({ [bodies]: [bodyOf(i, 0), bodyOf(i, 1), bodyOf(i, 2)], [order]: i, [flags]: i % 2 === 0 ? null : [true, false] });
    }
});

/** Writes members of each body in place, several times, marking each row changed once. */
const settle = System.create({ kernel: false, components: { with: [bodies] } }, row => {
    const values = row[bodies];
    for (let k = 0; k < 3; k++) {
        for (let i = 0; i < values.length; i++) {
            values[i].mass = values[i].mass * 2;
            values[i].position[2] = 0;
            values[i].resting = true;
        }
    }
    // Past the end: dropped.
    values[values.length].mass = 9;
    values[values.length + 1] = { position: [9, 9, 9], mass: 9, resting: false };
});

/** Replaces one body whole and one member as a tuple. */
const place = System.create({ kernel: false, components: { with: [bodies, order] } }, row => {
    const values = row[bodies];
    values[0] = { position: [row[order], -1, -2], mass: 7, resting: false };
    values[1].position = [5, 6, 7];
});

const grow = System.create({ kernel: false, components: { with: [bodies, order] } }, row => {
    row[bodies] = [...row[bodies], bodyOf(row[order], 9)];
});

const countChanged = System.create({ components: { with: [bodies], changed: [bodies] } }, (_row, { resources }) => {
    resources[changes] = resources[changes] + 1;
});
const resetChanges = System.create({}, ({ resources }) => { resources[changes] = 0; });

/** Kept past their runs, so given as copies: a whole array and one element. */
const kept: unknown[] = [];
const keep = System.create({ readonly: true, components: { with: [bodies] } }, row => {
    kept.push(row[bodies], row[bodies][1]);
});

/** Each row's total mass, as a joined thread reads it, by order. */
const masses = new Map<number, number>();
const weigh = System.create({ readonly: true, components: { with: [bodies, order] } }, row => {
    let total = 0;
    for (const body of row[bodies]) total += body.mass;
    masses.set(row[order], total);
});

/**
 * Scales positions through members, in a proven loop and at an index read from the row, which may be past the end:
 * as a kernel and as written.
 */
const scaleKernel = System.create({ kernel: true, components: { with: [bodies, order] } }, row => {
    const values = row[bodies];
    for (let i = 0; i < values.length; i++) {
        values[i].position[0] = values[i].position[0] * 3 + 1;
        values[i].mass = values[i].mass + values[i].position[1];
    }
    const at = row[order];
    values[at].mass = 100;
    row[order] = values[at + 1].mass + 0 !== values[at + 1].mass + 0 ? -1 : at;
});
const scaleWritten = System.create({ kernel: false, components: { with: [bodies, order] } }, row => {
    const values = row[bodies];
    for (let i = 0; i < values.length; i++) {
        values[i].position[0] = values[i].position[0] * 3 + 1;
        values[i].mass = values[i].mass + values[i].position[1];
    }
    const at = row[order];
    values[at].mass = 100;
    row[order] = values[at + 1].mass + 0 !== values[at + 1].mass + 0 ? -1 : at;
});

const ordered = (world: ReturnType<typeof createWorld>): Promise<readonly Entity[]> =>
    select(world, Query.create({ with: [order] }), { order: { [order]: true } });

/** Whether `done` holds within `milliseconds`, checked a turn of the event loop at a time. */
const eventually = async (done: () => boolean, milliseconds = 2000): Promise<boolean> => {
    const end = performance.now() + milliseconds;
    while (!done() && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 1));
    return done();
};

describe("arrays of structs", () => {
    it("are stored as given and read back outside systems as arrays of plain objects", async () => {
        const world = createWorld({ [workers]: 0, [route]: [[1, 2, 3], [4, 5, 6]] });
        await world.run(spawn, { count: 2 });
        const entities = await ordered(world);
        const values = await readEach(world, entities, bodies);
        expect(values).toEqual([0, 1].map(i => [bodyOf(i, 0), bodyOf(i, 1), bodyOf(i, 2)]));
        expect(values.every(value => Array.isArray(value) && Array.isArray(value[0]?.position))).toBe(true);
        expect(await readEach(world, entities, flags)).toEqual([null, [true, false]]);
        expect(await readResource(world, route)).toEqual([[1, 2, 3], [4, 5, 6]]);
        await world.dispose();
    });
    it("are written member by member and element by element in place, each row marked changed once, past the end dropped", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 3 });
        await world.run(countChanged);
        await world.run(resetChanges);
        await world.run(settle);
        await world.run(countChanged);
        expect(await readResource(world, changes)).toBe(3);
        const settled = (i: number, k: number): Body => ({ position: [i, k, 0], mass: (k + 0.5) * 8, resting: true });
        expect(await readEach(world, await ordered(world), bodies)).toEqual([0, 1, 2].map(i => [settled(i, 0), settled(i, 1), settled(i, 2)]));
        await world.run(place);
        expect((await readEach(world, await ordered(world), bodies))[2]).toEqual([{ position: [2, -1, -2], mass: 7, resting: false }, { position: [5, 6, 7], mass: 12, resting: true }, settled(2, 2)]);
        await world.dispose();
    });
    it("change length only when replaced whole", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 2 });
        await world.run(grow);
        expect((await readEach(world, await ordered(world), bodies)).map(value => value?.length)).toEqual([4, 4]);
        await world.dispose();
    });
    it("escape a reading system as copies, plain objects", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 1 });
        kept.length = 0;
        await world.run(keep);
        await world.run(settle);
        expect(kept).toEqual([[bodyOf(0, 0), bodyOf(0, 1), bodyOf(0, 2)], bodyOf(0, 1)]);
        await world.dispose();
    });
    it("are read on a joined thread, from shared memory", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 3 });
        const channel = new MessageChannel();
        const sharing = world.share(channel.port1);
        const remote = await join(channel.port2, { threads: [] });
        await sharing;
        masses.clear();
        remote.add(weigh);
        for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setTimeout(resolve, 0));
        await world.run(settle);
        expect(await eventually(() => masses.size === 3 && masses.get(1) === 8 * 4.5)).toBe(true);
        await remote.dispose();
        await world.dispose();
    });
    it("give the same values written by a WASM kernel, a JS kernel and the body as written", async () => {
        const results = [];
        for (const [system, options] of [[scaleKernel, {}], [scaleKernel, { wasm: false }], [scaleWritten, {}]] as const) {
            const world = createWorld({ [workers]: 0 }, options);
            await world.run(spawn, { count: 5 });
            const entities = [...await ordered(world)];
            await world.run(system);
            results.push([await readEach(world, entities, bodies), await readEach(world, entities, order)]);
            await world.dispose();
        }
        expect(results[1]).toEqual(results[0]);
        expect(results[2]).toEqual(results[0]);
        // Orders 0 and 1 read the next body; 2 reads past the end, NaN; 3 and 4 write past it, dropped.
        expect(results[0][1]).toEqual([0, 1, -1, -1, -1]);
        expect(results[0][0][1]).toEqual([{ position: [4, 0, 1], mass: 0.5, resting: true }, { position: [4, 1, 2], mass: 100, resting: false }, { position: [4, 2, 3], mass: 4.5, resting: true }]);
    });
});

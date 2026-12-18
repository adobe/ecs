// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "../../interface/entity/entity.js";
import type { F32, U8 } from "../../interface/math/index.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld, join } from "./create.js";
import { readEach, readResource, select } from "./reads.test-helper.js";

const weights = Symbol();
const order = Symbol();
const levels = Symbol();
const spectrum = Symbol();
const changes = Symbol();

declare module "@adobe/ecs" {
    export interface Components {
        [weights]: { type: readonly F32[] };
        [order]: { type: number };
        [levels]: { type: readonly U8[] | null };
    }
    export interface Resources {
        [spectrum]: { type: readonly number[]; default: [] };
        [changes]: { type: number; default: 0 };
    }
}

const spawn = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) commands.spawn([weights, order, levels])({ [weights]: [i, i + 0.5, i + 0.25], [order]: i, [levels]: i % 2 === 0 ? null : [i, 300] });
});

/** Doubles each weight in place, three times over, which marks each row changed once. */
const double = System.create({ components: { with: [weights] } }, row => {
    for (let k = 0; k < 3; k++) {
        const values = row[weights];
        for (let i = 0; i < values.length; i++) values[i] = values[i] * 2;
    }
});

const countChanged = System.create({ components: { with: [weights], changed: [weights] } }, (_row, { resources }) => {
    resources[changes] = resources[changes] + 1;
});

/** Replaces each row's weights by one longer. */
const grow = System.create({ components: { with: [weights, order] } }, row => {
    row[weights] = [...row[weights], row[order]];
});

/** Writes past the end, which is dropped. */
const overflow = System.create({ components: { with: [weights] } }, row => {
    row[weights][10] = 99;
});

const setLevels = System.create({ components: { with: [levels, order] } }, row => {
    row[levels] = row[order] % 3 === 0 ? null : [row[order]];
});

const setSpectrum = System.create({}, ({ resources }, input: { readonly values: readonly number[] }) => {
    resources[spectrum] = input.values;
    resources[spectrum][0] = -1;
});

/** What a reading system keeps past its run: copies, which later writes leave as they were. */
const kept: (readonly F32[])[] = [];
const keep = System.create({ readonly: true, components: { with: [weights] } }, row => {
    kept.push(row[weights]);
});

/** Each row's total weight, by its order, as a joined thread reads it. */
const sums = new Map<number, number>();
const sum = System.create({ readonly: true, components: { with: [weights, order] } }, row => {
    let total = 0;
    for (const weight of row[weights]) total += weight;
    sums.set(row[order], total);
});

/** Writes the spectrum's first element in place. */
const bump = System.create({}, ({ resources }) => {
    resources[spectrum][0] = resources[spectrum][0] + 1;
});

/**
 * The same body, as a kernel and as written: scales each element, reads one past the end, and writes past the end,
 * through a proven loop, a guarded index, a strided loop and an index read from the row.
 */
/**
 * Scales each element, through a proven loop and a strided one, then writes and reads at an index read from the row,
 * past the end where it's the length or more: a read there is NaN, a write dropped. As a kernel and as written.
 */
const scaleKernel = System.create({ kernel: true, components: { with: [weights, order] } }, row => {
    const values = row[weights];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 3 + 1;
    let pairs = 0;
    for (let i = 0; i + 1 < values.length; i += 2) pairs += values[i] * values[i + 1];
    const at = row[order];
    values[at] = pairs;
    row[order] = values[at + 1] + 0 !== values[at + 1] + 0 ? -1 : at;
});
const scaleWritten = System.create({ kernel: false, components: { with: [weights, order] } }, row => {
    const values = row[weights];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 3 + 1;
    let pairs = 0;
    for (let i = 0; i + 1 < values.length; i += 2) pairs += values[i] * values[i + 1];
    const at = row[order];
    values[at] = pairs;
    row[order] = values[at + 1] + 0 !== values[at + 1] + 0 ? -1 : at;
});

const tablesOf = System.create({ readonly: true, tables: { components: [weights], resources: [spectrum] } }, ({ tables }) => tables);

const sumAll = System.create({ readonly: true }, ({ resources }) => resources[spectrum].reduce((sum, value) => sum + value, 0));

/** Whether `done` holds within `milliseconds`, checked a turn of the event loop at a time. */
const eventually = async (done: () => boolean, milliseconds = 2000): Promise<boolean> => {
    const end = performance.now() + milliseconds;
    while (!done() && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 1));
    return done();
};

const ordered = (world: ReturnType<typeof createWorld>): Promise<readonly Entity[]> =>
    select(world, Query.create({ with: [order] }), { order: { [order]: true } });

describe("arrays of numbers", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    it("are stored as given and read back outside systems as arrays", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 4 });
        const entities = await ordered(world);
        const values = await readEach(world, entities, weights);
        expect(values.every(value => Array.isArray(value))).toBe(true);
        expect(values).toEqual([[0, 0.5, 0.25], [1, 1.5, 1.25], [2, 2.5, 2.25], [3, 3.5, 3.25]]);
        // U8 elements wrap, as a typed array of them stores them; `null` is a value of its own.
        expect(await readEach(world, entities, levels)).toEqual([null, [1, 44], null, [3, 44]]);
        await world.dispose();
    });
    it("are written element by element in place, each row marked changed once", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 5 });
        await world.run(countChanged);
        await world.run(System.create({}, ({ resources }) => { resources[changes] = 0; }));
        await world.run(double);
        await world.run(countChanged);
        expect(await readResource(world, changes)).toBe(5);
        expect(await readEach(world, await ordered(world), weights)).toEqual([0, 1, 2, 3, 4].map(i => [i * 8, (i + 0.5) * 8, (i + 0.25) * 8]));
        await world.dispose();
    });
    it("change length only when replaced whole, and drop writes past their end", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 3 });
        await world.run(grow);
        await world.run(overflow);
        expect(await readEach(world, await ordered(world), weights)).toEqual([[0, 0.5, 0.25, 0], [1, 1.5, 1.25, 1], [2, 2.5, 2.25, 2]]);
        await world.run(setLevels);
        expect(await readEach(world, await ordered(world), levels)).toEqual([null, [1], [2]]);
        await world.dispose();
    });
    it("are given as resources, and outside systems as arrays", async () => {
        const world = createWorld({ [workers]: 0, [spectrum]: [1, 2, 3] });
        expect(await world.run(sumAll)).toBe(6);
        await world.run(setSpectrum, { values: [4, 5] });
        const value = await readResource(world, spectrum);
        expect(Array.isArray(value)).toBe(true);
        expect(value).toEqual([-1, 5]);
        await world.dispose();
    });
    it("are given to tables as arrays", async () => {
        const world = createWorld({ [workers]: 0, [spectrum]: [1, 2] });
        await world.run(spawn, { count: 2 });
        const tables = await world.run(tablesOf);
        const column = tables.archetypes[0]?.columns[weights];
        expect(column?.kind === "values" && column.values.every(value => Array.isArray(value))).toBe(true);
        expect(column?.kind === "values" ? [...column.values].sort() : null).toEqual([[0, 0.5, 0.25], [1, 1.5, 1.25]]);
        expect(tables.resources[spectrum]).toEqual([1, 2]);
        expect(Array.isArray(tables.resources[spectrum])).toBe(true);
        await world.dispose();
    });
    it("give the same values written by a WASM kernel, a JS kernel and the body as written, past their ends too", async () => {
        const results = [];
        for (const [system, options] of [[scaleKernel, {}], [scaleKernel, { wasm: false }], [scaleWritten, {}]] as const) {
            const world = createWorld({ [workers]: 0 }, options);
            await world.run(spawn, { count: 6 });
            await world.run(System.create({ components: { with: [order] } }, row => { row[order] = row[order] % 4; }));
            const entities = [...await ordered(world)];
            await world.run(system);
            results.push([await readEach(world, entities, weights), await readEach(world, entities, order)]);
            await world.dispose();
        }
        expect(results[1]).toEqual(results[0]);
        expect(results[2]).toEqual(results[0]);
        // A row whose order is 2 or 3 reads past the end, NaN, and one whose order is 3 writes there, which is dropped.
        expect(results[0][1]).toEqual([0, 0, 1, 1, -1, -1]);
        expect(results[0][0][5]).toEqual([10, 11.5, 10.75]);
    });
    it("are reported changed in place with their values before and after, as arrays", async () => {
        const world = createWorld({ [workers]: 0, [spectrum]: [1, 2] });
        const changed = await world.run(bump, { changes: true });
        expect(changed.resources).toEqual([{ key: spectrum, previous: [1, 2], next: [2, 2] }]);
        expect(changed.resources.every(change => Array.isArray(change.previous) && Array.isArray(change.next))).toBe(true);
        await world.dispose();
    });
    it("escape a reading system as copies", async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 2 });
        kept.length = 0;
        await world.run(keep);
        await world.run(double);
        expect(kept.every(value => Array.isArray(value))).toBe(true);
        expect(kept).toEqual([[0, 0.5, 0.25], [1, 1.5, 1.25]]);
        await world.dispose();
    });
    it("are read on a joined thread, from shared memory, before and after it joined", async () => {
        const world = createWorld({ [workers]: 0, [spectrum]: [1, 2] });
        await world.run(spawn, { count: 3 });
        const channel = new MessageChannel();
        const sharing = world.share(channel.port1);
        const remote = await join(channel.port2, { threads: [] });
        await sharing;
        sums.clear();
        remote.add(sum);
        for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setTimeout(resolve, 0));
        await world.run(double);
        expect(await eventually(() => sums.size === 3 && sums.get(2) === 8 * 6.75)).toBe(true);
        await world.run(grow);
        expect(await eventually(() => sums.size === 3 && sums.get(2) === 8 * 6.75 + 2 && sums.get(0) === 6)).toBe(true);
        expect(await remote.run(sumAll)).toBe(3);
        await remote.dispose();
        await world.dispose();
    });
    it("are held as typed arrays of their own where there's no shared memory", async () => {
        vi.stubGlobal("crossOriginIsolated", false);
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn, { count: 3 });
        await world.run(double);
        await world.run(grow);
        expect(await readEach(world, await ordered(world), weights)).toEqual([0, 1, 2].map(i => [i * 8, (i + 0.5) * 8, (i + 0.25) * 8, i]));
        await world.dispose();
    });
});

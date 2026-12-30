// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from "../../interface/entity/entity.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { workers } from "../../interface/resources/workers.js";
import { readEach, select } from "./reads.test-helper.js";
import { createWorld } from "./create.js";
import { countingWorkers } from "./platforms.test-helper.js";

/** Scenarios of `up` across workers, run built in node and from source in chromium. */

const local = Symbol("upWorkersTest/local");
const world = Symbol("upWorkersTest/world");
const parent = Symbol("upWorkersTest/parent");
const lift = Symbol("upWorkersTest/lift");

declare module "@adobe/ecs" {
    interface Components {
        [local]: { type: number };
        [world]: { type: number };
        [parent]: { type: Entity; reference: "owner" };
        [lift]: { type: number };
    }
}


const propagate = System.create({
    kernel: true,
    components: { with: [local, world], changed: [local] },
    up: { through: parent },
}, (row, { up }) => {
    row[world] = (up === null ? 0 : up[world]) + row[local] * 2;
});
/** 100 trees, each a root with 40 levels of two children, ordered so storage order isn't depth order. */
const grow = System.create({}, ({ commands }) => {
    for (let tree = 0; tree < 100; tree++) {
        let level = [commands.spawn([local, world])({ [local]: tree, [world]: 0 })];
        for (let depth = 1; depth < 40; depth++) {
            const at = level[depth % level.length];
            level = [commands.spawn([local, world, parent])({ [local]: depth, [world]: 0, [parent]: at }), commands.spawn([local, world, parent])({ [local]: -depth, [world]: 0, [parent]: at })];
        }
    }
});
/** As `propagate`, where `lift` is there: rows without it are groups, giving their parent's value on. */
const propagateLift = System.create({
    kernel: true,
    components: { with: [world], optional: [lift] },
    up: { through: parent },
}, (row, { up }) => {
    const own = row[lift];
    row[world] = (up === null ? 0 : up[world]) + (own ?? 0);
    if (own !== undefined) row[lift] = own + 1;
});
/** 400 chains of 12, of which every other row, down and across, lacks `lift`. */
const growGroups = System.create({}, ({ commands }) => {
    for (let chain = 0; chain < 400; chain++) {
        let at: Entity | null = null;
        for (let depth = 0; depth < 12; depth++) {
            const entity: Entity = commands.spawn([world])({ [world]: 0 });
            if ((chain + depth) % 2 === 0) commands.add(entity, lift, chain + depth);
            if (at !== null) commands.add(entity, parent, at);
            at = entity;
        }
    }
});
const nudge = System.create({ components: { with: [local] } }, row => {
    if (row[local] === 7) row[local] = 70;
});

type Simulated = { readonly values: readonly (number | null)[]; readonly windows: number };

/** Values after `propagateLift` runs twice, sorted, and the windows opened on workers meanwhile. */
export const simulateGroups = async (count: number, wasm: boolean): Promise<Simulated> => {
    const counting = countingWorkers();
    await using ecs = createWorld({ [workers]: count }, { minimumChunk: 64, wasm, pool: counting.platform });
    await ecs.run(growGroups);
    const before = counting.posted("window");
    await ecs.run(propagateLift);
    await ecs.run(propagateLift);
    const windows = counting.posted("window") - before;
    return { values: (await readEach(ecs, await select(ecs, Query.create({ with: [world] })), world)).sort((a, b) => (a ?? 0) - (b ?? 0)), windows };
};

/** Values after `propagate` runs around a nudge, sorted, and the windows opened on workers meanwhile. */
export const simulate = async (count: number, wasm: boolean): Promise<Simulated> => {
    const counting = countingWorkers();
    const ecs = createWorld({ [workers]: count }, { minimumChunk: 64, wasm, pool: counting.platform });
    try {
        await ecs.run(grow);
        const before = counting.posted("window");
        await ecs.run(propagate);
        await ecs.run(nudge);
        await ecs.run(propagate);
        await ecs.run(propagate);
        const windows = counting.posted("window") - before;
        const values = (await readEach(ecs, await select(ecs, Query.create({ with: [world] })), world)).sort((a, b) => (a ?? 0) - (b ?? 0));
        return { values, windows };
    }
    finally {
        await ecs.dispose();
    }
};

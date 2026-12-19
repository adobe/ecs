// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from "../interface/entity/entity.js";
import { workers } from "../interface/resources/workers.js";
import { System } from "../interface/system/system.js";
import { createWorld } from "../implementation/index.js";
import type { World } from "../interface/world/world.js";
import type { Benchmark } from "./benchmark.js";
import { fastest } from "./suite.js";

// References whose type requires components of their targets, `Entity<C>`, against plain ones: what moving entities
// costs a world holding them, and what a target losing a required component costs with many holders.

const mark = Symbol("references/mark");
const moved = Symbol("references/moved");
const flag = Symbol("references/flag");
const plain = Symbol("references/plain");
const typed = Symbol("references/typed");

declare module "@adobe/ecs" {
    export interface Components {
        [mark]: { type: true };
        [moved]: { type: number };
        [flag]: { type: true };
        [plain]: { type: Entity; reference: "weak" };
        [typed]: { type: Entity<[typeof mark]>; reference: "weak" };
    }
}

/** Entities each sync point moves, and holders of one target. */
const count = 100_000;

let target = Entity.none;
let holders = 0;

/** One target and `count` holders of it through `reference`, beside `count` entities the benchmarks move. */
const seed = System.create({}, ({ commands }, input: { readonly typed: boolean; readonly holders: number }) => {
    target = commands.spawn([mark])();
    for (let k = 0; k < input.holders; k++) {
        if (input.typed) commands.spawn([typed])({ [typed]: target });
        else commands.spawn([plain])({ [plain]: target });
    }
    for (let k = 0; k < count; k++) commands.spawn([moved])({ [moved]: k });
});

const addFlag = System.create({ components: { with: [moved], not: [flag] } }, (row, { commands }) => { commands.add(row.entity, flag); });
const removeFlag = System.create({ components: { with: [flag] } }, (row, { commands }) => { commands.remove(row.entity, flag); });

const unmark = System.create({}, ({ commands }) => { commands.remove(target, mark); });
const remark = System.create({}, ({ commands }) => {
    commands.add(target, mark);
    for (let k = 0; k < holders; k++) commands.spawn([typed])({ [typed]: target });
});
const countHeld = System.create({ readonly: true, components: { with: [typed] } }, () => { holders++; });

const moving = (useTyped: boolean) => async (): Promise<number> => {
    const world = createWorld({ [workers]: 0 });
    try {
        await world.run(seed, { typed: useTyped, holders: 1_000 });
        return await fastest(async () => {
            await world.run(addFlag);
            await world.run(removeFlag);
        }) / 2;
    }
    finally {
        await world.dispose();
    }
};

/** The fastest of repeated runs of `unmark`, each on a world whose one target `count` holders refer to again. */
const fanIn = async (): Promise<number> => {
    const world: World = createWorld({ [workers]: 0 });
    try {
        await world.run(seed, { typed: true, holders: count });
        let best = Infinity;
        const end = performance.now() + 1000;
        for (let sample = 0; sample < 3 || performance.now() < end; sample++) {
            const start = performance.now();
            await world.run(unmark);
            best = Math.min(best, performance.now() - start);
            holders = 0;
            await world.run(countHeld);
            if (holders !== 0) throw new Error(`${holders} typed references outlived their target's mark.`);
            holders = count;
            await world.run(remark);
        }
        return best;
    }
    finally {
        await world.dispose();
    }
};

const moveBest = { bytes: 16, basis: "Moving an entity reads and writes its 8-byte id at least." };

export const referenceBenchmarks: readonly Benchmark[] = [
    {
        name: "move rows plain references",
        operation: "Adding a tag to 100K entities, then removing it, in a world whose 1K references to another entity are plain `Entity`: the sync point's cost with references the world needn't check on a move.",
        per: "moved entities",
        n: count,
        typical: [1_000, 100_000],
        best: moveBest,
        run: moving(false),
    },
    {
        name: "move rows typed references",
        operation: "The same with the references typed `Entity<[mark]>`, so every entity a sync point moves is checked against the holders requiring something of it: the cost of reference targets where they're used.",
        per: "moved entities",
        n: count,
        typical: [1_000, 100_000],
        best: moveBest,
        run: moving(true),
    },
    {
        name: "reference target loses required 100K holders",
        operation: "One entity losing the component that 100K weak references to it require, so the sync point removes every one: a shared target, such as a material or a layer, losing what its users need.",
        per: "holders",
        n: count,
        typical: [1, 10_000],
        best: { bytes: 16, basis: "Each holder's reference is read and its row moved." },
        run: fanIn,
    },
];

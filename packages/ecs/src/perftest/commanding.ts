// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { F32, U32 } from "../interface/math/index.js";
import { System } from "../interface/system/system.js";
import { workers } from "../interface/resources/workers.js";
import { createWorld } from "../implementation/world/create.js";
import type { Benchmark } from "./benchmark.js";
import type { Placement } from "./placed.js";

// Kernels computing every row, of which some issue a command: entities whose health runs out, or whose effect ends.

const health = Symbol("commanding/health");
const place = Symbol("commanding/place");
const burning = Symbol("commanding/burning");
declare module "@adobe/ecs" {
    export interface Components {
        [health]: { type: F32 };
        [place]: { type: U32 };
        [burning]: { type: true };
    }
}

const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) commands.spawn([health, place, burning])({ [health]: 1000, [place]: i });
});
const kill = System.create({ kernel: true, components: { with: [health, place] } }, (row, { commands }, input: { readonly share: number }) => {
    row[health] -= 1;
    if (row[place] % 1000 < input.share) commands.despawn(row.entity);
});
const revive = System.create({ kernel: false }, ({ commands }, input: { readonly count: number; readonly share: number }) => {
    for (let base = 0; base < input.count; base += 1000) for (let i = 0; i < input.share; i++) commands.spawn([health, place, burning])({ [health]: 1000, [place]: base + i });
});
const douse = System.create({ kernel: true, components: { with: [health, place] } }, (row, { commands }, input: { readonly share: number }) => {
    row[health] -= 1;
    if (row[place] % 1000 < input.share) commands.remove(row.entity, burning);
});
const ignite = System.create({ kernel: false, components: { with: [place], not: [burning] } }, (row, { commands }) => { commands.add(row.entity, burning); });

/** The fastest of `rounds` runs past the first `warmup`, each after `before`, which isn't timed. */
const after = async (before: () => Promise<unknown>, measured: () => Promise<unknown>, rounds: number, warmup: number): Promise<number> => {
    let best = Infinity;
    for (let i = 0; i < rounds; i++) {
        await before();
        const start = performance.now();
        await measured();
        if (i >= warmup) best = Math.min(best, performance.now() - start);
    }
    return best;
};

const best = { bytes: 16, basis: "Each row reads its 4-byte place and reads and writes its 4-byte health." };

const count = 1_000_000;

/** A kernel over `count` rows, `share` of each thousand commanding. */
const benchmark = (placement: Placement, command: "despawn" | "remove", share: number): Benchmark => ({
    name: `${command} from ${share / 10}% of 1M ${placement.label}`,
    operation: `A kernel updating every row and issuing a ${command} for ${share / 10}% of them, with the sync point applying them: health running out, effects ending.`,
    per: "rows",
    n: count,
    typical: [1_000, 1_000_000],
    best: { ...best, on: placement.on },
    run: async () => {
        const world = createWorld({ [workers]: placement.workers });
        await world.run(seed, { count });
        const result = await after(async () => {
            if (share === 0) return;
            if (command === "despawn") await world.run(revive, { count, share });
            else await world.run(ignite);
        }, () => command === "despawn" ? world.run(kill, { share }) : world.run(douse, { share }), 40, 8);
        await world.dispose();
        return result;
    },
});

export const commandingBenchmarks = (placements: readonly Placement[]): readonly Benchmark[] => placements.flatMap(placement => [
    ...[0, 10, 1000].map(share => benchmark(placement, "despawn", share)),
    benchmark(placement, "remove", 10),
]);

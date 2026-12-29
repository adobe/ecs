// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "../interface/entity/entity.js";
import type { I32 } from "../interface/math/i32/index.js";
import { workers } from "../interface/resources/workers.js";
import { System } from "../interface/system/system.js";
import type { World } from "../interface/world/world.js";
import { createWorld } from "../implementation/index.js";
import type { Benchmark } from "./benchmark.js";
import { threads } from "./placed.js";
import { fastest } from "./suite.js";

// Kernels on a world whose pool runs, by what their rows cost: ones over few rows that cost much, which gain from
// workers, and ones whose rows cost little, which lose by them.

const angle = Symbol("splits/angle");
const above = Symbol("splits/above");
const many = Symbol("splits/many");
declare module "@adobe/ecs" {
    export interface Components {
        [angle]: { type: number };
        [above]: { type: Entity; reference: "owner" };
        [many]: { type: number };
    }
}

const seed = System.create({}, ({ commands }, input: { readonly rows: number; readonly depth: number }) => {
    for (let i = 0; i < input.rows / input.depth; i++) {
        let previous = commands.spawn([angle])({ [angle]: i });
        for (let d = 1; d < input.depth; d++) previous = commands.spawn([angle, above])({ [angle]: i, [above]: previous });
    }
    for (let i = 0; i < 40_000; i++) commands.spawn([many])({ [many]: i });
});

/** Over rows enough to split by their number, so the pool starts. */
const halve = System.create({ kernel: true, components: { with: [many] } }, row => { row[many] = row[many] * 0.5; });

/** `steps` sines a row. */
export const turn = System.create({ kernel: true, components: { with: [angle] } }, (row, _context, input: { readonly steps: I32 }) => {
    let value = row[angle];
    for (let i = 0; i < input.steps; i++) value = Math.sin(value + i);
    row[angle] = value;
});

/** As `turn`, each row from its parent's. */
const turnUnder = System.create({ kernel: true, components: { with: [angle] }, up: { through: above } }, (row, { up }, input: { readonly steps: I32 }) => {
    let value = up === null ? row[angle] : up[angle];
    for (let i = 0; i < input.steps; i++) value = Math.sin(value + i);
    row[angle] = value;
});

/** One multiplication a row. */
export const scale = System.create({ kernel: true, components: { with: [angle] } }, row => { row[angle] = row[angle] * 0.99; });

/** A world of `rows` rows, in chains of `depth`, whose pool runs. */
export const pooledWorld = async (rows: number, depth = 1): Promise<World> => {
    const world = createWorld({ [workers]: threads });
    await world.run(seed, { rows, depth });
    for (let i = 0; i < 3; i++) await world.run(halve);
    return world;
};

const measured = async (rows: number, depth: number, run: (world: World) => Promise<unknown>): Promise<number> => {
    const world = await pooledWorld(rows, depth);
    try {
        return await fastest(() => run(world));
    }
    finally {
        await world.dispose();
    }
};

const sines = 400;
const described = { per: "rows", typical: [100, 100_000], best: { bytes: 16, basis: "Each row reads and writes its 8-byte value; its arithmetic is beyond that.", on: "threads" } } as const;

export const splitBenchmarks: readonly Benchmark[] = [
    ...[1_000, 8_000, 16_000, 60_000].map((rows): Benchmark => ({
        ...described,
        name: `heavy ${rows / 1_000}K workers`,
        operation: `A kernel of ${sines} sines a row over ${rows / 1_000}K rows, in a world with a pool: simulation, noise or solving, few rows that each cost microseconds.`,
        n: rows,
        run: () => measured(rows, 1, world => world.run(turn, { steps: sines })),
    })),
    ...[2_000, 8_000, 60_000].map((rows): Benchmark => ({
        ...described,
        name: `light ${rows / 1_000}K workers`,
        operation: `A kernel of one multiplication a row over ${rows / 1_000}K rows, in a world with a pool: any small per-row update.`,
        n: rows,
        run: () => measured(rows, 1, world => world.run(scale)),
    })),
    {
        ...described,
        name: "heavy up 8K workers",
        operation: `A kernel with \`up\` of ${sines} sines a row over 1K chains of 8, in a world with a pool: each depth has few rows that each cost microseconds.`,
        n: 8_000,
        run: () => measured(8_000, 8, world => world.run(turnUnder, { steps: sines })),
    },
];

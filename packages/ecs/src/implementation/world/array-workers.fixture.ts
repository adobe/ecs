// © 2026 Adobe. MIT License. See /LICENSE for details.
import { workers } from "../../interface/resources/workers.js";
import type { F32, Vec3 } from "../../interface/math/index.js";
import { Query } from "../../interface/query/query-type.js";
import { System } from "../../interface/system/system.js";
import { createWorld } from "./create.js";
import { countingWorkers } from "./platforms.test-helper.js";
import { readEach, select } from "./reads.test-helper.js";

/** Kernels over rows' and resources' arrays on pool workers, against the world's thread alone: built in node and from source in chromium. */

const at = Symbol("arrayWorkersTest/at");
const numbers = Symbol("arrayWorkersTest/numbers");
const bodies = Symbol("arrayWorkersTest/bodies");
const total = Symbol("arrayWorkersTest/total");
const copied = Symbol("arrayWorkersTest/copied");
const ballast = Symbol("arrayWorkersTest/ballast");
const weights = Symbol("arrayWorkersTest/weights");
const route = Symbol("arrayWorkersTest/route");

declare module "@adobe/ecs" {
    export interface Components {
        [at]: { type: Vec3 };
        [numbers]: { type: readonly F32[] };
        [bodies]: { type: readonly { readonly position: Vec3; readonly mass: F32; readonly resting: boolean }[] };
        [total]: { type: number };
        [copied]: { type: number };
        [ballast]: { type: readonly F32[] };
    }
    export interface Resources {
        [weights]: { type: readonly F32[]; default: [] };
        [route]: { type: readonly Vec3[]; default: [] };
    }
}

const rows = 2000;

const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) {
        commands.spawn([at, numbers, bodies, total])({
            [at]: [i, 0, 0],
            [numbers]: Array.from({ length: i % 5 }, (_, k) => k),
            [bodies]: Array.from({ length: i % 3 }, (_, k) => ({ position: [i, k, 0] as const, mass: k, resting: k === 1 })),
            [total]: 0,
        });
    }
});

/** Moves every third row, which the filtered kernels run. */
const move = System.create({ kernel: false, components: { with: [at] } }, row => {
    const [x, y, z] = row[at];
    if (x % 3 === 0) row[at] = [x, y + 1, z];
});

const fillNumbers = System.create({ kernel: true, components: { with: [at, numbers] } }, row => {
    const values = row[numbers];
    for (let i = 0; i < values.length; i++) values[i] = values[i] * 2 + row[at][0] + i;
    values[values.length + row[at][1]] = 9;
});
const fillNumbersChanged = System.create({ kernel: true, components: { with: [at, numbers], changed: [at] } }, row => {
    const values = row[numbers];
    for (let i = 0; i < values.length; i++) values[i] = values[i] + row[at][1] + i;
});
const fillBodies = System.create({ kernel: true, components: { with: [at, bodies] } }, row => {
    const values = row[bodies];
    for (let i = 0; i < values.length; i++) {
        values[i].position[2] = values[i].position[0] + i;
        values[i].mass = values[i].mass + 1;
        values[i].resting = !values[i].resting;
    }
    values[row[at][1]].mass = 50;
});
const fillBodiesChanged = System.create({ kernel: true, components: { with: [at, bodies], changed: [at] } }, row => {
    const values = row[bodies];
    for (let i = 0; i < values.length; i++) values[i].mass = values[i].mass + row[at][1];
});
/** Reads rows' arrays and resources' of numbers and of structs, those the fills changed. */
const sum = System.create({ kernel: true, components: { with: [numbers, bodies, total], changed: [numbers, bodies] } }, (row, { resources }) => {
    let result = 0;
    for (const value of row[numbers]) result += value;
    for (let i = 0; i < row[bodies].length; i++) result += row[bodies][i].mass + row[bodies][i].position[2] + (row[bodies][i].resting ? 1000 : 0);
    for (const weight of resources[weights]) result += weight;
    for (let i = 0; i < resources[route].length; i++) result += resources[route][i][1];
    row[total] = result;
});
/** Reads only a resource's array of structs. */
const addRoute = System.create({ kernel: true, components: { with: [total] } }, (row, { resources }) => {
    for (let i = 0; i < resources[route].length; i++) row[total] = row[total] + resources[route][i][0];
});
/** More scalars than a ring's task holds, so its WASM runs by message. */
const sumMany = System.create({ kernel: true, components: { with: [numbers, total] } }, (row, { resources }, input: { readonly a: Vec3; readonly b: Vec3; readonly c: Vec3; readonly d: Vec3; readonly e: Vec3; readonly f: Vec3; readonly g: Vec3 }) => {
    let result = row[total];
    for (const value of row[numbers]) result += value;
    for (let i = 0; i < resources[route].length; i++) result += resources[route][i][2];
    const { a, b, c, d, e, f, g } = input;
    row[total] = result + a[0] + a[1] + a[2] + b[0] + b[1] + b[2] + c[0] + c[1] + c[2] + d[0] + d[1] + d[2] + e[0] + e[1] + e[2] + f[0] + f[1] + f[2] + g[0] + g[1] + g[2];
});
/** Commands make it a JS kernel wherever it runs. */
const copy = System.create({ kernel: true, components: { with: [numbers, bodies] } }, (row, { commands }) => {
    let result = 0;
    for (const value of row[numbers]) result += value;
    for (let i = 0; i < row[bodies].length; i++) result += row[bodies][i].mass;
    commands.add(row.entity, copied, result);
});

/** Kernels that read only the length of a resource's array of structs: in the ring, by message and with commands. */
const addLength = System.create({ kernel: true, components: { with: [at, total] } }, (row, { resources }) => {
    row[total] = resources[route].length + row[at][0];
});
const addLengthMany = System.create({ kernel: true, components: { with: [at, total] } }, (row, { resources }, input: { readonly a: Vec3; readonly b: Vec3; readonly c: Vec3; readonly d: Vec3; readonly e: Vec3; readonly f: Vec3; readonly g: Vec3 }) => {
    const { a, b, c, d, e, f, g } = input;
    row[total] = resources[route].length + row[at][0] + a[0] + a[1] + a[2] + b[0] + b[1] + b[2] + c[0] + c[1] + c[2] + d[0] + d[1] + d[2] + e[0] + e[1] + e[2] + f[0] + f[1] + f[2] + g[0] + g[1] + g[2];
});
const copyLength = System.create({ kernel: true, components: { with: [at] } }, (row, { commands, resources }) => {
    commands.add(row.entity, copied, resources[route].length + row[at][0]);
});
/** Starts the pool, in WASM and in JS: an array of numbers is cloned as the view it is. */
const addWeights = System.create({ kernel: true, components: { with: [total] } }, (row, { resources }) => {
    for (const weight of resources[weights]) row[total] = row[total] + weight;
});

const fills = System.create({ systems: [fillNumbers, fillBodies] });
const changedFills = System.create({ systems: [fillNumbersChanged, fillBodiesChanged] });

/** Gives rows arrays of other lengths, whose records replace theirs, which later ones reuse. */
const replace = System.create({ kernel: false, components: { with: [at, numbers, bodies] } }, (row, {}, input: { readonly longer: number }) => {
    const [x] = row[at];
    row[numbers] = Array.from({ length: (x + input.longer) % 7 }, (_, k) => x + k);
    row[bodies] = Array.from({ length: (x + input.longer) % 4 }, (_, k) => ({ position: [x, k, 1] as const, mass: k + x, resting: false }));
});

/** Despawns rows, so the last ones move into their places. */
const thin = System.create({ kernel: false, components: { with: [at] } }, (row, { commands }) => {
    if (row[at][0] % 7 === 0) commands.despawn(row.entity);
});

/** One array of 4M numbers, whose record makes the memory grow. */
const grow = System.create({}, ({ commands }) => {
    commands.spawn([ballast])({ [ballast]: new Array<number>(1 << 22).fill(1) });
});

export type Run = {
    /** After each stage, every row's values, in order of `at`. */
    readonly stages: readonly unknown[];
    /** The windows opened on workers and the kernel runs posted to them. */
    readonly windows: number;
    readonly runs: number;
    /** The workers started. */
    readonly started: number;
};

const vectors = { a: [1, 2, 3], b: [1, 2, 3], c: [1, 2, 3], d: [1, 2, 3], e: [1, 2, 3], f: [1, 2, 3], g: [1, 2, 3] } as const;

/**
 * Runs every kernel after each change to the arrays' storage: none, their records replaced twice, rows despawned, the
 * archetype grown and the memory grown.
 */
export const arraysOnWorkers = async (count: number, wasm: boolean): Promise<Run> => {
    const counting = countingWorkers();
    const world = createWorld({ [workers]: count, [weights]: [0.5, 0.25], [route]: [[1, 2, 3], [4, 5, 6]] }, { minimumChunk: 64, wasm, pool: counting.platform });
    try {
        const stages: unknown[] = [];
        const stage = async (): Promise<void> => {
            await world.run(fills);
            await world.run(move);
            await world.run(changedFills);
            await world.run(sum);
            await world.run(addRoute);
            await world.run(sumMany, vectors);
            await world.run(copy);
            const entities = await select(world, Query.create({ with: [at] }), { order: { [at]: true } });
            stages.push(await Promise.all(([at, numbers, bodies, total, copied] as const).map(key => readEach(world, entities, key))));
        };
        await world.run(seed, { count: rows });
        await stage();
        await stage();
        for (const longer of [1, 3]) {
            await world.run(replace, { longer });
            await stage();
        }
        await world.run(thin);
        await stage();
        await world.run(seed, { count: 3 * rows });
        await stage();
        await world.run(grow);
        await world.run(replace, { longer: 5 });
        await stage();
        return { stages, windows: counting.posted("window"), runs: counting.posted("run"), started: counting.started() };
    }
    finally {
        await world.dispose();
    }
};

/** What rows hold after one kernel reading a resource's length, with the pool started, and the workers started. */
export const lengthsOnWorkers = async (kernel: "ring" | "message" | "commands", count: number, wasm: boolean): Promise<{ readonly values: unknown; readonly started: number }> => {
    const counting = countingWorkers();
    const world = createWorld({ [workers]: count, [weights]: [0.5, 0.25], [route]: [[1, 2, 3], [4, 5, 6]] }, { minimumChunk: 64, wasm, pool: counting.platform });
    try {
        await world.run(seed, { count: rows });
        for (let run = 0; run < 3; run++) await world.run(addWeights);
        for (let run = 0; run < 3; run++) {
            if (kernel === "message") await world.run(addLengthMany, vectors);
            else await world.run(kernel === "ring" ? addLength : copyLength);
        }
        await world.run(addWeights);
        const entities = await select(world, Query.create({ with: [at] }), { order: { [at]: true } });
        return { values: await Promise.all(([total, copied] as const).map(key => readEach(world, entities, key))), started: counting.started() };
    }
    finally {
        await world.dispose();
    }
};

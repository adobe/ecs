// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from "../../interface/entity/entity.js";
import { Query } from "../../interface/query/query-type.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { createWorld } from "./create.js";
import { catchOutOfBand, runOutcome, runRan } from "./outcomes.test-helper.js";
import { countingWorkers } from "./platforms.test-helper.js";
import { readEach, readResource, select } from "./reads.test-helper.js";
import type { WorkerPort } from "./worker-platform.js";

/** Kernels over few rows, split by what they cost, by a clock the test sets: built in node and from source in chromium. */

const value = Symbol("costsTest/value");
const shown = Symbol("costsTest/shown");
const above = Symbol("costsTest/above");
const hit = Symbol("costsTest/hit");
const total = Symbol("costsTest/total");
const slots = Symbol("costsTest/slots");
declare module "@adobe/ecs" {
    export interface Components {
        [value]: { type: number };
        [shown]: { type: number };
        [above]: { type: Entity; reference: "owner" };
        [hit]: { type: number };
    }
    export interface Resources {
        [total]: { type: number; reduce: "+" };
        /** Long enough that cores writing it at once don't contend for its lines. */
        [slots]: { type: Uint32Array; length: 131072 };
    }
}

const rows = 600;

/** Pairs of rows, the second under the first, but for the eleventh, which is under nothing. */
const seed = System.create({}, ({ commands }) => {
    for (let i = 0; i < rows / 2; i++) {
        const root = commands.spawn([value, shown])({ [value]: i, [shown]: 0 });
        commands.spawn([value, shown, above])({ [value]: -i, [shown]: 0, [above]: i === 10 ? Entity.none : root });
    }
});

/** Rows enough to split by their number. */
const seedMany = System.create({}, ({ commands }) => {
    for (let i = 0; i < 20_000; i++) commands.spawn([value])({ [value]: i });
});

const turn = System.create({ kernel: true, components: { with: [value] } }, row => { row[value] = Math.sin(row[value]) * 20; });
const raise = System.create({ kernel: true, components: { with: [value] } }, row => { row[value] = row[value] + 1; });
const show = System.create({ kernel: true, components: { with: [value, shown] }, after: [turn] }, row => { row[shown] = row[shown] + row[value] * 3; });
const fused = System.create([turn, show]);
const under = System.create({ kernel: true, components: { with: [value, shown] }, up: { through: above } }, (row, { up }) => {
    row[shown] = (up === null ? 1 : up[shown]) + row[value];
});
/** Commands make it a JS kernel. */
const mark = System.create({ kernel: true, components: { with: [value] } }, (row, { commands }) => {
    if (row[value] > 10) commands.add(row.entity, hit, row[value] * 2);
});
/** Marks each row by a command, throwing at the eleventh when it `fails`, after the commands of the ten before it. */
const trace = System.create({ kernel: true, components: { with: [value, above] }, lookup: { roots: { with: [value] } } }, (row, { commands, lookup: { roots } }, input: { readonly mark: number; readonly fails: boolean }) => {
    const root = roots(row[above]);
    // @ts-expect-error the eleventh row's root is none, so reading through it throws, as a kernel failing partway does
    commands.add(row.entity, shown, input.fails ? root[value] * 0 + input.mark : input.mark);
});
const sum = System.create({ kernel: true, components: { with: [value] } }, (row, { reduce }) => { reduce[total](row[value] * 0.1); });
/** Every row writes one element, which the last keeps. */
const write = System.create({ kernel: true, components: { with: [value] } }, (row, { resources }) => { resources[slots][0] = row[value] + 1000; });
const systems = { ring: turn, fused, under, commands: mark, sum, write } as const;

export type Kind = keyof typeof systems;

/** A clock that moves on by its `pace`, in milliseconds, each time it's read, so each timed run takes that long. */
const pacedClock = (pace: number) => {
    let time = 0;
    const clock = { pace, now: (): number => time += clock.pace };
    return clock;
};

/** The clock's pace, in milliseconds, at which a kernel's cost starts workers in a few runs. */
export const slow = 50;

/** Lets workers' messages arrive. */
const turnLoop = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 1));

/**
 * Runs a kernel over 600 rows `count` times, or until workers run it and four times more, each run it's timed taking
 * `pace` milliseconds: how many workers each run used, how many started, and every value after.
 */
export const runs = async (kind: Kind, threads: number, pace: number, count: number | null, options: { readonly wasm?: boolean; readonly minimumChunk?: number } = {}): Promise<{ readonly used: readonly number[]; readonly started: number; readonly values: unknown }> => {
    const counting = countingWorkers();
    const world = createWorld({ [workers]: threads }, { ...options, now: pacedClock(pace).now, pool: counting.platform });
    try {
        await world.run(seed);
        const used: number[] = [];
        for (let left = count ?? 5000; left > 0; left--) {
            const ran = (await runRan(world, systems[kind])).workers;
            used.push(ran);
            if (count === null && ran > 0 && left > 4) left = 5;
            await turnLoop();
        }
        const entities = await select(world, Query.create({ with: [value] }));
        const values = [await Promise.all(([value, shown, hit] as const).map(key => readEach(world, entities, key))), await readResource(world, total), kind === "write" ? (await readResource(world, slots))[0] : null];
        return { used, started: counting.started(), values };
    }
    finally {
        await world.dispose();
    }
};

/** How many workers started for a kernel that takes long for thirty runs then throws partway, and how many rows its last run marked. */
export const throwing = async (threads: number): Promise<{ readonly started: number; readonly marked: number }> => {
    const counting = countingWorkers();
    const world = createWorld({ [workers]: threads }, { now: pacedClock(slow).now, pool: counting.platform });
    try {
        await world.run(seed);
        for (let i = 0; i < 30; i++) {
            await world.run(trace, { mark: 1, fails: false });
            await turnLoop();
        }
        // Its run rejects, and the commands before it threw still apply.
        await runOutcome(world, trace, { mark: 2, fails: true });
        const marks = await readEach(world, await select(world, Query.create({ with: [above] })), shown);
        return { started: counting.started(), marked: marks.filter(mark => mark === 2).length };
    }
    finally {
        await world.dispose();
    }
};

/**
 * Pool workers whose messages to the world wait until they're let through, the last started of which dies at `die`, or
 * as they're given kernels to load.
 */
const heldWorkers = (diesLoading = false) => {
    const counting = countingWorkers();
    const deaths: ((error: Error) => void)[] = [];
    const die = (): void => deaths[deaths.length - 1]?.(new Error("a worker died"));
    let through: () => void = () => {};
    const opened = new Promise<void>(resolve => { through = resolve; });
    const start = (): WorkerPort | null => {
        const port = counting.platform.start();
        if (port === null) return null;
        return {
            ...port,
            post: (message, transfer) => {
                if (diesLoading && message.kind === "kernels" && message.kernels.length > 0) die();
                port.post(message, transfer);
            },
            onMessage: handler => port.onMessage(message => void opened.then(() => handler(message))),
            onDeath: handler => {
                deaths.push(handler);
                port.onDeath(handler);
            },
        };
    };
    return { counting, platform: { count: counting.platform.count, start }, through, die };
};

/** Runs finished here, over workers that started but haven't answered, and the workers a later run used once they had. */
export const startingBeside = async (): Promise<{ readonly started: number; readonly beside: readonly number[]; readonly after: number }> => {
    const { counting, platform, through } = heldWorkers();
    const world = createWorld({ [workers]: 3 }, { now: pacedClock(slow).now, pool: platform });
    try {
        await world.run(seed);
        for (let i = 0; i < 100 && counting.started() === 0; i++) await world.run(turn);
        const started = counting.started();
        const beside: number[] = [];
        for (let i = 0; i < 5; i++) beside.push((await runRan(world, turn)).workers);
        through();
        let after = 0;
        for (let i = 0; i < 5000 && after === 0; i++) {
            await turnLoop();
            after = (await runRan(world, turn)).workers;
        }
        return { started, beside, after };
    }
    finally {
        through();
        await world.dispose();
    }
};

const resize = System.create({}, ({ resources }, input: { readonly size: number }) => { resources[workers] = input.size; });

/** Workers started and ended once a world is disposed, or first given none, while its workers are starting. */
export const endedWhileStarting = async (resized: boolean): Promise<{ readonly started: number; readonly terminated: number }> => {
    const { counting, platform, through } = heldWorkers();
    const world = createWorld({ [workers]: 3 }, { now: pacedClock(slow).now, pool: platform });
    await world.run(seed);
    for (let i = 0; i < 100 && counting.started() === 0; i++) await world.run(turn);
    if (resized) {
        await world.run(resize, { size: 0 });
        await world.run(turn);
    }
    through();
    await world.dispose();
    // A resized pool ends on its own, which nothing waits for.
    for (let i = 0; i < 2000 && counting.terminated() < counting.started(); i++) await turnLoop();
    return { started: counting.started(), terminated: counting.terminated() };
};

/** Runs a kernel until workers run it, up to `limit` runs: how many ran the last. */
const untilWorkers = async (world: ReturnType<typeof createWorld>, system: typeof turn, limit: number): Promise<number> => {
    let used = 0;
    for (let i = 0; i < limit && used === 0; i++) {
        used = (await runRan(world, system)).workers;
        await turnLoop();
    }
    return used;
};

/** The workers a second kernel used once its cost started them, the first removed while those for its own were starting. */
export const removedWhileStarting = async (): Promise<{ readonly used: number; readonly started: number; readonly terminated: number }> => {
    const { counting, platform, through } = heldWorkers();
    const world = createWorld({ [workers]: 3 }, { now: pacedClock(slow).now, pool: platform });
    try {
        await world.run(seed);
        world.add(turn);
        for (let i = 0; i < 100 && counting.started() === 0; i++) await world.run(turn);
        world.remove(turn);
        through();
        for (let i = 0; i < 2000 && counting.terminated() < 3; i++) await turnLoop();
        return { used: await untilWorkers(world, raise, 1000), started: counting.started(), terminated: counting.terminated() };
    }
    finally {
        through();
        await world.dispose();
    }
};

/**
 * With a worker dying while those a kernel's cost started are starting, or loading its kernel: what was reported, the
 * workers any later run used, how many started and ended, then how many had started once rows enough called for them.
 */
export const diesStarting = async (loading: boolean): Promise<{ readonly reported: readonly string[]; readonly used: number; readonly started: number; readonly terminated: number; readonly byRows: number }> => {
    const { counting, platform, through, die } = heldWorkers(loading);
    const world = createWorld({ [workers]: 3 }, { now: pacedClock(slow).now, pool: platform });
    using caught = catchOutOfBand();
    try {
        await world.run(seed);
        for (let i = 0; i < 100 && counting.started() === 0; i++) await world.run(turn);
        if (!loading) die();
        through();
        for (let i = 0; i < 2000 && counting.terminated() < 3; i++) await turnLoop();
        const used = await untilWorkers(world, turn, 100);
        const result = { reported: caught.messages(), used, started: counting.started(), terminated: counting.terminated() };
        if (!loading) {
            await world.run(seedMany);
            await world.run(turn);
        }
        return { ...result, byRows: counting.started() };
    }
    finally {
        through();
        await world.dispose();
    }
};

/** The workers a kernel split by its cost used, then those of twenty runs after one of them died. */
export const diesRunning = async (): Promise<{ readonly used: number; readonly after: readonly number[] }> => {
    const { platform, through, die } = heldWorkers();
    through();
    const world = createWorld({ [workers]: 3 }, { now: pacedClock(slow).now, pool: platform });
    try {
        await world.run(seed);
        const used = await untilWorkers(world, turn, 5000);
        die();
        const after: number[] = [];
        for (let i = 0; i < 20; i++) {
            const { outcome, error } = await runOutcome(world, turn);
            if (error !== undefined) throw error;
            after.push(outcome.workers);
        }
        return { used, after };
    }
    finally {
        await world.dispose();
    }
};

/**
 * A kernel measured as taking long here, so workers run it, whose own clocks then find it takes little: the workers its
 * first run on them used, and those of the ten runs after it left them, or null if it never did in 1,000 runs.
 */
export const leavesWorkers = async (): Promise<{ readonly used: number; readonly after: readonly number[] | null }> => {
    const clock = pacedClock(slow);
    const world = createWorld({ [workers]: 3 }, { now: clock.now });
    try {
        await world.run(seed);
        let used = 0;
        for (let i = 0; i < 5000 && used === 0; i++) {
            used = (await runRan(world, turn)).workers;
            await turnLoop();
        }
        clock.pace = 0;
        for (let i = 0; i < 1000; i++) {
            if ((await runRan(world, turn)).workers > 0) continue;
            const after: number[] = [];
            for (let k = 0; k < 10; k++) after.push((await runRan(world, turn)).workers);
            return { used, after };
        }
        return { used, after: null };
    }
    finally {
        await world.dispose();
    }
};

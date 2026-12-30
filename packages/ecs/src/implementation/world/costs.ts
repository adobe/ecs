// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * What a WASM kernel's rows cost over one archetype, by which it's split across workers when it has too few rows to be
 * split by their number. Each run adds what it measured, on whichever threads ran it, and the next run takes it in.
 */
export type Cost = {
    /** Milliseconds and rows the last run measured, and the most of those rows that could be split at once. */
    spent: number;
    rows: number;
    most: number;
    /** The same of the runs since the average last moved, and how many. */
    windowSpent: number;
    windowRows: number;
    windowRuns: number;
    /** The last window's milliseconds a row, an average that rises at once and falls slowly, and the one decisions use. */
    last: number;
    average: number;
    perRow: number;
    /** Milliseconds workers would have saved over the last runs in a row that were worth starting them for. */
    saved: number;
    /** Whether the current run is timed, on whichever threads run it, how many runs until the next that is, and how many after it. */
    timed: boolean;
    wait: number;
    interval: number;
};

/**
 * Milliseconds of work on one thread from which it's split. Workers asleep since the last frame, on cores clocked down,
 * take most of what they save below it (`perf.md`).
 */
export const splitCost = 0.8;
/** Milliseconds of work on one thread from which a run counts toward starting workers, since a clocked down core's look long. */
const startCost = 2 * splitCost;
/** Milliseconds workers must have saved, had they run, before they start: about what starting them takes. */
const startWorth = 100;
/** Rows below which a kernel is never timed, so small archetypes cost no more than they did. */
export const timedRows = 64;
/** What waking one more worker adds to a run, in milliseconds, at a frame's cadence; back to back it's a tenth of that. */
const wakeCost = 0.2;
/** The most runs between two that are timed, once a kernel costs far less than splitting is worth. */
const longestInterval = 32;
/** Milliseconds, or runs, a window measures before the average moves, so a coarse clock's steps even out. */
const windowCost = 10 * splitCost;
const windowRuns = 16;
/** Runs a window measures when they take far too little to split, so a kernel that turned cheap soon leaves workers. */
const cheapWindowRuns = 4;
/** How far the average moves from the cost decisions use before they follow it, so a kernel near the threshold stays put. */
const band = 1.5;

export const createCost = (): Cost => ({
    spent: 0, rows: 0, most: 0, windowSpent: 0, windowRows: 0, windowRuns: 0, last: 0, average: 0, perRow: 0, saved: 0, timed: false, wait: 0, interval: 0,
});

/** Starts a run in a world of up to `workers` workers: takes in what the last one measured, and decides whether this one is timed. */
export const beginRun = (cost: Cost, workers: number): void => {
    if (cost.rows > 0) {
        // NaN where a worker's time was lost.
        if (cost.spent >= 0) takeIn(cost, workers);
        cost.spent = cost.rows = cost.most = 0;
    }
    cost.timed = cost.wait === 0;
    if (!cost.timed) cost.wait--;
};

/** Counts rows that are timed: `rows` run as one, by any number of workers. */
export const countRows = (cost: Cost, rows: number): void => {
    cost.rows += rows;
    if (rows > cost.most) cost.most = rows;
};

/** Whether a run of as many rows as the last taking `spent` milliseconds costs far less than splitting is worth. */
const isCheap = (spent: number, cost: Cost): boolean => spent / cost.rows * cost.most * 8 < splitCost;

const takeIn = (cost: Cost, workers: number): void => {
    // Every run is timed while its cost splits it, or is near it.
    const far = isCheap(cost.spent, cost) && cost.perRow * cost.most < splitCost;
    cost.interval = far ? Math.min(longestInterval, Math.max(1, cost.interval * 2)) : 0;
    cost.wait = cost.interval;
    cost.windowSpent += cost.spent;
    cost.windowRows += cost.rows;
    cost.windowRuns++;
    const runs = isCheap(cost.windowSpent / cost.windowRuns, cost) ? cheapWindowRuns : windowRuns;
    if (cost.windowSpent >= windowCost || cost.windowRuns >= runs) closeWindow(cost, workers);
};

const closeWindow = (cost: Cost, workers: number): void => {
    const now = cost.windowSpent / cost.windowRows;
    // The lesser of two windows in a row, so one interrupted run counts for nothing.
    const held = Math.min(now, cost.last);
    cost.last = now;
    cost.average = held > cost.average ? held : cost.average + (held - cost.average) / 4;
    if (cost.average > cost.perRow * band || cost.average * band < cost.perRow) cost.perRow = cost.average;
    const total = held * cost.most;
    const used = Math.min(workers, worthOf(total));
    cost.saved = total < startCost ? 0 : cost.saved + (total - total / used - used * wakeCost) * cost.windowRuns;
    cost.windowSpent = cost.windowRows = cost.windowRuns = 0;
};

/** Where one more worker would add as much waking as it takes off the work: at the square root of one over the other. */
const worthOf = (total: number): number => Math.round(Math.sqrt(total / wakeCost));

/** How many workers `rows` rows are worth by their cost, once workers run: 0 below `splitCost`. */
export const workersWorth = (cost: Cost, rows: number): number => {
    const total = cost.perRow * rows;
    return total < splitCost ? 0 : worthOf(total);
};

/** Whether starting workers is worth it: they'd have saved, over its last runs, about what starting them takes. */
export const startsWorkers = (cost: Cost): boolean => cost.saved >= startWorth;

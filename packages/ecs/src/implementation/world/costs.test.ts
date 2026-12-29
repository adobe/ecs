// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { beginRun, countRows, createCost, splitCost, startsWorkers, workersWorth, type Cost } from "./costs.js";

const rows = 1000;

/** One run of `milliseconds`, measured if it's timed. */
const run = (cost: Cost, milliseconds: number): void => {
    beginRun(cost, 15);
    if (!cost.timed) return;
    cost.spent += milliseconds;
    countRows(cost, rows);
};
/** The workers the next run is worth. */
const worth = (cost: Cost): number => {
    beginRun(cost, 15);
    return workersWorth(cost, rows);
};

describe("a kernel's cost", () => {
    it("is worth workers once its runs take long, more of them the longer they take", () => {
        const counts = [splitCost * 0.9, splitCost * 1.1, 10, 100].map(milliseconds => {
            const cost = createCost();
            for (let i = 0; i < 50; i++) run(cost, milliseconds);
            return worth(cost);
        });
        expect(counts[0]).toBe(0);
        expect(counts[1]).toBeGreaterThan(1);
        expect(counts[2]).toBeGreaterThan(counts[1]);
        expect(counts[3]).toBeGreaterThan(counts[2]);
    });

    it("counts one interrupted run for nothing", () => {
        const cost = createCost();
        for (let i = 0; i < 100; i++) {
            run(cost, i % 10 === 0 ? 50 : 0.01);
            expect(workersWorth(cost, rows)).toBe(0);
        }
    });

    it("falls back below the threshold once runs measured on workers take little", () => {
        const cost = createCost();
        for (let i = 0; i < 10; i++) run(cost, 10);
        expect(worth(cost)).toBeGreaterThan(1);
        let runs = 0;
        while (worth(cost) > 0 && runs < 100) {
            run(cost, 0.01);
            runs++;
        }
        expect(runs).toBeGreaterThan(1);
        expect(runs).toBeLessThan(60);
    });

    it("stays where it is while a cost near the threshold varies", () => {
        for (const start of [splitCost * 0.95, splitCost * 1.05]) {
            const cost = createCost();
            for (let i = 0; i < 50; i++) run(cost, start);
            const first = worth(cost);
            for (let i = 0; i < 200; i++) {
                run(cost, splitCost * (i % 4 < 2 ? 0.85 : 1.15));
                expect(workersWorth(cost, rows)).toBe(first);
            }
        }
    });

    it("rarely changes sides near the threshold, by a coarse clock and with noise", () => {
        for (const step of [0.1, 1]) {
            const cost = createCost();
            let time = 0;
            let changes = 0;
            let split = false;
            for (let i = 0; i < 20_000; i++) {
                beginRun(cost, 15);
                if (workersWorth(cost, rows) > 0 !== split) {
                    split = !split;
                    changes++;
                }
                const begun = Math.floor(time / step) * step;
                // Within 30% of the threshold, by a sequence without a period the steps could follow.
                time += splitCost * (0.7 + 0.6 * ((i * 0.618034) % 1));
                if (cost.timed) {
                    cost.spent += Math.floor(time / step) * step - begun;
                    countRows(cost, rows);
                }
                time += 2.37;
            }
            expect(changes).toBeLessThan(30);
        }
    });

    it("starts workers only for what they'd save over many runs in a row, sooner the more it costs", () => {
        const startedAt = (costOf: (i: number) => number): number => {
            const cost = createCost();
            for (let i = 0; i < 1000; i++) {
                beginRun(cost, 15);
                if (startsWorkers(cost)) return i;
                if (!cost.timed) continue;
                cost.spent += costOf(i);
                countRows(cost, rows);
            }
            return -1;
        };
        expect(startedAt(() => splitCost * 1.5)).toBe(-1);
        expect(startedAt(i => i % 40 < 20 ? 2 : 0.1)).toBe(-1);
        expect(startedAt(() => 2)).toBeGreaterThan(100);
        expect(startedAt(() => 15)).toBeGreaterThan(5);
        expect(startedAt(() => 15)).toBeLessThan(20);
        expect(startedAt(() => 200)).toBeLessThan(5);
    });

    it("isn't raised by a coarse clock's steps", () => {
        const cost = createCost();
        for (let i = 0; i < 1000; i++) {
            run(cost, i % 3 === 0 ? 0.1 : 0);
            expect(workersWorth(cost, rows)).toBe(0);
        }
    });

    it("is timed on every run while it's near the threshold or past it, and rarely once it's far below", () => {
        const timedOf = (milliseconds: number): number => {
            const cost = createCost();
            let timed = 0;
            for (let i = 0; i < 1000; i++) {
                run(cost, milliseconds);
                if (cost.timed) timed++;
            }
            return timed;
        };
        expect(timedOf(splitCost / 2)).toBe(1000);
        expect(timedOf(0.001)).toBeLessThan(40);
        expect(timedOf(0.001)).toBeGreaterThan(20);
    });

    it("is timed rarely where many small parts, each run after the last, add up to a long run", () => {
        const cost = createCost();
        let timed = 0;
        for (let i = 0; i < 1000; i++) {
            beginRun(cost, 15);
            if (!cost.timed) continue;
            timed++;
            for (let part = 0; part < 1000; part++) countRows(cost, rows);
            cost.spent += 2;
        }
        expect(timed).toBeLessThan(40);
    });

    it("is timed on every run while its cost splits it, however little the last ones took", () => {
        const cost = createCost();
        for (let i = 0; i < 3; i++) run(cost, 10);
        while (worth(cost) > 0) {
            expect(cost.timed).toBe(true);
            countRows(cost, rows);
        }
        expect(workersWorth(cost, rows)).toBe(0);
    });

    it("leaves out a run a worker's time was lost from", () => {
        const cost = createCost();
        run(cost, 10);
        run(cost, 10);
        const before = worth(cost);
        run(cost, NaN);
        expect(worth(cost)).toBe(before);
    });
});

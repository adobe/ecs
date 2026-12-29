// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type * as Fixture from "./pool.fixture.js";

/** The pool over its ports: the cases, over the fixture built for node or from source. */
export const poolCases = (load: () => Promise<typeof Fixture>) => describe("createPool", () => {
    it("fails tasks on a worker that couldn't load, rather than hang", async () => {
        const fixture = await load();
        const { message, same } = await fixture.unloadable();
        expect(message).toContain("failed");
        // Later tasks fail immediately too.
        expect(same).toBe(true);
    }, 30000);

    it("fails a ring's task with what its worker threw, and runs the tasks after it", async () => {
        const { failed, after } = await (await load()).failedTasks();
        expect(failed).toEqual(Array(4).fill("Worker can't run this task."));
        expect(after).toBeUndefined();
    }, 30000);

    it("fails a task it can't post, and runs the ones after it", async () => {
        const [failed, after] = await (await load()).unclonable();
        expect(failed).toContain("cloned");
        expect(after).toBeUndefined();
    }, 30000);

    it("reports every failure when more tasks are in flight than a ring holds", async () => {
        const failed = await (await load()).failedPastRing();
        expect(failed).toEqual(failed.map((_, i) => i % 2 === 1));
    }, 30000);

    it("releases its control state when terminated, so pools of new sizes don't grow what the arena holds", async () => {
        const fixture = await load();
        for (const [before, after] of await fixture.released()) {
            expect(before).toBeGreaterThan(0);
            expect(after).toBe(0);
        }
    }, 30000);

    it("fails every task of a worker whose memory is shorter than the length the world stored", async () => {
        const fixture = await load();
        const [before, during, after] = await fixture.shortMemory();
        expect(before).toBeUndefined();
        expect(during).toContain("short of");
        // The worker stays broken, since views it made may be stale.
        expect(after).toContain("short of");
    }, 30000);
});

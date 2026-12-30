// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type * as Fixture from "./costs.fixture.js";

/** Kernels split by what their rows cost: the cases, over the fixture built for node or from source. */
export const costsCases = (load: () => Promise<typeof Fixture>) => describe("kernels over few rows", () => {
    for (const [name, kind] of [["alone", "ring"], ["fused", "fused"], ["with `up`", "under"]] as const) {
        it(`run on workers once they take long, ${name}, with the results of the world's thread`, async () => {
            const { runs, slow } = await load();
            const pooled = await runs(kind, 3, slow, null);
            const alone = await runs(kind, 0, slow, pooled.used.length);
            expect(pooled.used[0]).toBe(0);
            expect(pooled.used.slice(-5)).toEqual([3, 3, 3, 3, 3]);
            expect(alone.started).toBe(0);
            expect(pooled.values).toEqual(alone.values);
        });
    }
    it("stay on the world's thread while they take little, starting no workers", async () => {
        const { runs } = await load();
        for (const kind of ["ring", "fused", "under"] as const) expect((await runs(kind, 3, 0.01, 30)).started).toBe(0);
    });
    for (const [name, kind, wasm] of [["running as JS", "ring", false], ["issuing commands", "commands", true], ["reducing", "sum", true], ["writing one place", "write", true]] as const) {
        it(`stay on the world's thread however long they take, ${name}, so results don't depend on it`, async () => {
            const { runs, slow } = await load();
            const offered = await runs(kind, 3, slow, 30, { wasm });
            expect(offered.started).toBe(0);
            expect(offered.values).toEqual((await runs(kind, 0, slow, 30, { wasm })).values);
        });
    }
    it("as JS, throwing partway, leave the commands of the rows before, however long they took", async () => {
        const { throwing } = await load();
        for (const threads of [0, 3]) expect(await throwing(threads)).toEqual({ started: 0, marked: 10 });
    });
    it("stay on the world's thread with one worker, which would only take its place", async () => {
        const { runs, slow } = await load();
        expect((await runs("ring", 1, slow, 30)).started).toBe(0);
    });
    it("are split by their number alone where a test sets the chunk's size", async () => {
        const { runs, slow } = await load();
        expect((await runs("ring", 3, slow, 30, { minimumChunk: 10_000 })).started).toBe(0);
        expect((await runs("ring", 3, 0, 8, { minimumChunk: 64 })).used[7]).toBe(3);
    });
    it("leave workers once workers find they take little", async () => {
        const { used, after } = await (await load()).leavesWorkers();
        expect(used).toBe(3);
        expect(after).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    });
    it("run on the world's thread while the workers they start are starting", async () => {
        expect(await (await load()).startingBeside()).toEqual({ started: 3, beside: [0, 0, 0, 0, 0], after: 3 });
    });
    for (const [name, resized] of [["disposed", false], ["given no workers", true]] as const) {
        it(`end workers still starting when the world is ${name}`, async () => {
            expect(await (await load()).endedWhileStarting(resized)).toEqual({ started: 3, terminated: 3 });
        });
    }
    it("start workers anew after the kernel others were starting for was removed", async () => {
        expect(await (await load()).removedWhileStarting()).toEqual({ used: 3, started: 6, terminated: 3 });
    });
    for (const [name, loading] of [["starting", false], ["loading the kernel", true]] as const) {
        it(`stay on the world's thread, reporting nothing, once a worker dies ${name}`, async () => {
            expect(await (await load()).diesStarting(loading)).toEqual({ reported: [], used: 0, started: 3, terminated: 3, byRows: loading ? 3 : 6 });
        });
    }
    it("return to the world's thread once a worker dies", async () => {
        expect(await (await load()).diesRunning()).toEqual({ used: 3, after: Array.from({ length: 20 }, () => 0) });
    });
});

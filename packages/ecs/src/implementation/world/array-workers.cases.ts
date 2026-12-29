// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type * as Fixture from "./array-workers.fixture.js";

/** Kernels over arrays of numbers and of structs on workers: the cases, over the fixture built for node or from source. */
export const arrayWorkersCases = (load: () => Promise<typeof Fixture>) => describe("kernels over rows' arrays, with workers", () => {
    for (const [name, wasm] of [["WASM", true], ["JS", false]] as const) {
        it(`read and write them in ${name} as the world's thread does, as their records, their archetype and the memory change`, async () => {
            const { arraysOnWorkers } = await load();
            const alone = await arraysOnWorkers(0, wasm);
            const pooled = await arraysOnWorkers(3, wasm);
            expect(alone.runs + alone.windows).toBe(0);
            // As JS they run on the world's thread, so they start no workers.
            expect(pooled.started).toBe(wasm ? 3 : 0);
            expect(pooled.runs > 0).toBe(wasm);
            expect(pooled.windows > 0).toBe(wasm);
            expect(pooled.stages).toEqual(alone.stages);
        });
    }
    for (const [name, kernel, wasm] of [["JS", "ring", false], ["WASM by message", "message", true], ["JS with commands", "commands", true]] as const) {
        it(`read only a resource's length in ${name}`, async () => {
            const { lengthsOnWorkers } = await load();
            const alone = await lengthsOnWorkers(kernel, 0, wasm);
            const pooled = await lengthsOnWorkers(kernel, 3, wasm);
            expect(pooled.started).toBe(3);
            expect(pooled.values).toEqual(alone.values);
        });
    }
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { System, World, workers, type Vec3, type Vec4 } from "@adobe/ecs";
import { advance, palette, spawn, trail } from "./index.js";

describe("comets", () => {
    it("move each trail a point along each frame, its head by its heading, in place", async () => {
        // Kernels run here: under Vitest's module runner, node workers can't load the sources.
        await using world = World.create({ [workers]: 0 });
        await world.run(spawn, { count: 3, length: 4, width: 100, height: 100 });
        const read = async (): Promise<{ trails: (readonly Vec3[])[]; colors: readonly Vec4[] }> => {
            const trails: (readonly Vec3[])[] = [];
            let colors: readonly Vec4[] = [];
            await world.run(System.create({ readonly: true, components: { with: [trail] } }, (row, { resources }) => {
                trails.push(row[trail]);
                colors = resources[palette];
            }));
            return { trails, colors };
        };
        const [start] = (await read()).trails.map(points => points[0]);
        await world.run(advance);
        const once = (await read()).trails[0];
        await world.run(advance);
        const { trails, colors } = await read();
        const [twice] = trails;
        if (start === undefined || once === undefined || twice === undefined) throw new Error("no comets");
        const step = once[0].map((value, axis) => value - (start[axis] ?? 0));
        // The head moved twice by its heading, the next point is where the head was, the rest still at the start.
        twice[0].forEach((value, axis) => expect(value).toBeCloseTo((start[axis] ?? 0) + 2 * (step[axis] ?? 0), 4));
        expect(twice[1]).toEqual(once[0]);
        expect(twice.slice(2)).toEqual([start, start]);
        expect(Math.hypot(...step)).toBeGreaterThanOrEqual(1);
        expect(colors).toHaveLength(16);
        expect(colors[0]).toEqual([1, 1, 1, 1]);
    });
});

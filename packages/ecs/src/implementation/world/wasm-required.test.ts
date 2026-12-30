// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Index } from "../../interface/indexes/index-type.js";
import { Query } from "../../interface/query/query-type.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { createWorld } from "./create.js";
import { readEach, select } from "./reads.test-helper.js";
import { height, tag, width } from "./wasm-required.test-helper.js";

const seed = System.create(({ commands }) => {
    commands.spawn([width])({ [width]: 2 });
    commands.spawn([width, height])({ [width]: 2, [height]: 3 });
});
const doubled = System.create({ kernel: "wasm", components: { with: [width] } }, row => { row[width] = row[width] * 2; });
const raised = System.create({ kernel: "wasm", components: { with: [width], optional: [height] } }, row => { row[width] = row[width] + (row[height] ?? 1); });
const tagged = Index.create({ key: [tag] });
/** Has no WASM, which the build can't tell, since it looks up through an index. */
const hypotenuse = System.create({ kernel: "wasm", components: { with: [width] }, lookup: { same: { index: tagged } } }, (row, { lookup }) => {
    row[width] = Math.hypot(row[width], 1, 2) + lookup.same(1).length;
});
const hypotenuseAsJs = System.create({ kernel: true, components: { with: [width] }, lookup: { same: { index: tagged } } }, (row, { lookup }) => {
    row[width] = Math.hypot(row[width], 1, 2) + lookup.same(1).length;
});

const widths = async (world: ReturnType<typeof createWorld>) => (await readEach(world, await select(world, Query.create({ with: [width] })), width)).sort();

afterEach(() => { vi.unstubAllGlobals(); });

describe("a system requiring WASM", () => {
    it("runs, over entities lacking an optional component too", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(seed);
        await world.run(doubled);
        await world.run(raised);
        expect(await widths(world)).toEqual([5, 7]);
    });

    it("fails to register, saying why, where only the world can tell it has none, and leaves the world as it was", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(seed);
        for (let attempt = 0; attempt < 2; attempt++) {
            await expect(world.run(hypotenuse)).rejects.toThrow(/^Kernel ".*hypotenuse": its kernel: "wasm" requires WASM, and it has none: it calls Math\.hypot with more than two arguments, and WASM imports it taking two\.$/);
        }
        expect(await widths(world)).toEqual([2, 2]);
        await world.run(hypotenuseAsJs);
        expect(await widths(world)).toEqual([3, 3]);
    });

    it("runs as JS, without failing, where memory isn't shared", async () => {
        vi.stubGlobal("crossOriginIsolated", false);
        await using world = createWorld({ [workers]: 0 });
        await world.run(seed);
        await world.run(doubled);
        await world.run(raised);
        expect(await widths(world)).toEqual([5, 7]);
        await world.run(hypotenuse);
    });

    it("runs as JS, without failing, in a world without WASM", async () => {
        await using world = createWorld({ [workers]: 0 }, { wasm: false });
        await world.run(seed);
        await world.run(doubled);
        expect(await widths(world)).toEqual([4, 4]);
        await world.run(hypotenuse);
    });
});

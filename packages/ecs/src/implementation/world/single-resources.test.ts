// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { F32 } from "../../interface/math/index.js";
import { giveAccess, identify } from "../../interface/registry/ids.test-helper.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { createWorld, join } from "./create.js";

const gravity = Symbol("singleResourcesTest/gravity");
const level = Symbol("singleResourcesTest/level");
const enabled = Symbol("singleResourcesTest/enabled");
const off = Symbol("singleResourcesTest/off");
const nothing = Symbol("singleResourcesTest/nothing");
const zero = Symbol("singleResourcesTest/zero");
const speed = Symbol("singleResourcesTest/speed");
const height = Symbol("singleResourcesTest/height");
const canvas = Symbol("singleResourcesTest/canvas");
declare module "@adobe/ecs" {
    export interface Threads {
        singleResourcesTest: true;
    }
    export interface Components {
        [height]: { type: F32 };
    }
    export interface Resources {
        [gravity]: { type: -9.8 };
        [level]: { type: 3 };
        [enabled]: { type: true };
        [off]: { type: false };
        [nothing]: { type: null };
        [zero]: { type: -0 };
        [speed]: { type: number; default: 1 };
        [canvas]: { type: { readonly draw: () => void } | null; thread: "singleResourcesTest"; default: null };
    }
}

/** `System.create` as code the build doesn't see calls it, with the access a build would have given. */
const unseen = (writes: readonly symbol[], body: (context: { readonly resources: { [key: symbol]: unknown } }) => unknown, reads: readonly symbol[] = [], id?: string): System<void> => {
    const declaration = giveAccess({}, { resources: { read: reads, write: writes } });
    if (id !== undefined) identify(declaration, id);
    return Reflect.apply(Reflect.get(System, "create"), System, [declaration, body]);
};
const refused = (name: string): string => `"singleResourcesTest/${name}" is given a value its type doesn't take.`;

const inlined = System.create(({ resources }) => [resources[gravity], resources[enabled], resources[nothing], resources[zero]]);
const stored = unseen([], ({ resources }) => [resources[gravity], resources[enabled], resources[nothing], resources[zero]], [gravity, enabled, nothing, zero]);

describe("a resource whose type is one value", () => {
    it("reads the same where the build writes it in and where it's stored", async () => {
        await using world = createWorld({ [workers]: 0 });
        expect(await world.run(inlined)).toEqual([-9.8, true, null, -0]);
        expect(await world.run(stored)).toEqual([-9.8, true, null, -0]);
    });

    it("takes only that value from World.create, so both reads agree", async () => {
        for (const [key, value, name] of [[gravity, -9.7, "gravity"], [enabled, false, "enabled"], [nothing, 0, "nothing"], [gravity, undefined, "gravity"], [gravity, NaN, "gravity"]] as const) {
            expect(() => createWorld({ [key]: value })).toThrow(refused(name));
        }
        // 0 is how -0 comes back from JSON, and both reads still give the type's own.
        const given: object = { [workers]: 0, [gravity]: -9.8, [enabled]: true, [nothing]: null, [zero]: 0 };
        await using world = createWorld(given);
        expect(await world.run(inlined)).toEqual([-9.8, true, null, -0]);
        expect(await world.run(stored)).toEqual([-9.8, true, null, -0]);
    });

    it("fails a system the build can't see for writing it another, and takes its own", async () => {
        await using world = createWorld({ [workers]: 0 });
        await expect(world.run(unseen([gravity], ({ resources }) => { resources[gravity] = 5; }))).rejects.toThrow(refused("gravity"));
        await world.run(unseen([gravity], ({ resources }) => { resources[gravity] = -9.8; }));
        expect(await world.run(stored)).toEqual([-9.8, true, null, -0]);
        await world.run(unseen([speed], ({ resources }) => { resources[speed] = 5; }));
        expect(await world.run(System.create(({ resources }) => resources[speed]))).toBe(5);
    });

    it("fails commands.spawnTables giving it another", async () => {
        await using world = createWorld({ [workers]: 0 });
        const resources: { [key: symbol]: unknown } = { [gravity]: 1 };
        await expect(world.run(System.create(({ commands }) => { commands.spawnTables([], { resources }); }))).rejects.toThrow(`commands.spawnTables: ${refused("gravity")}`);
        resources[gravity] = -9.8;
        await world.run(System.create(({ commands }) => { commands.spawnTables([], { resources }); }));
        expect(await world.run(stored)).toEqual([-9.8, true, null, -0]);
    });

    it("fails a joined thread's system for writing it another", async () => {
        await using world = createWorld({ [workers]: 0 });
        const channel = new MessageChannel();
        const shared = world.share(channel.port1);
        const remote = await join(channel.port2, { threads: ["singleResourcesTest"] });
        await shared;
        await expect(world.run(onThread)).rejects.toThrow(refused("gravity"));
        await remote.dispose();
    });

    it("passes a changed filter on a system's first run only, and holds its conditions", async () => {
        await using world = createWorld({ [workers]: 0 });
        let ran = 0;
        const watching = System.create({ resources: { changed: [gravity] } }, ({ resources }) => { ran += resources[gravity] === -9.8 ? 1 : 100; });
        for (let k = 0; k < 3; k++) await world.run(watching);
        expect(ran).toBe(1);
        let on = 0;
        const conditional = System.create({ resources: { not: [off, nothing] } }, ({ resources }) => { if (resources[enabled]) on++; });
        await world.run(conditional);
        await world.run(System.create({ resources: { is: [off] } }, () => { on += 100; }));
        expect(on).toBe(1);
    });

    it("computes the same in JS and WASM kernels as in a body as written", async () => {
        for (const wasm of [true, false]) {
            await using world = createWorld({ [workers]: 0 }, { wasm });
            await world.run(System.create(({ commands }) => { for (let k = 0; k < 9; k++) commands.spawn([height])({ [height]: k }); }));
            await world.run(scale);
            const heights: number[] = [];
            await world.run(System.create({ readonly: true, components: { with: [height] } }, row => { heights.push(row[height]); }));
            expect(heights).toEqual(Array.from({ length: 9 }, (_, k) => k * 3 - 3));
        }
    });
});

const scale = System.create({ kernel: "wasm", components: { with: [height] } }, (row, { resources }) => {
    if (resources[enabled]) row[height] = row[height] * resources[level] - resources[level];
});
const onThread = unseen([gravity, canvas], ({ resources }) => { resources[canvas] = null; resources[gravity] = 1; }, [], "singleResourcesTest#onThread");

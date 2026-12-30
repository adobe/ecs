// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, Index, System, Vec3, workers, type F32, type I32 } from "../../index.js";
import { definitionOf } from "../../interface/registry/index.js";
import { kernelOf } from "./attach-kernel.js";
import { createWorld } from "./create.js";
import { bindKernel } from "./kernels.js";
import { runReported } from "./outcomes.test-helper.js";
import { createState } from "./state.js";

type Pose = { readonly position: Vec3; readonly scale: F32 };

const world = Symbol("upOptionalTest/world");
const local = Symbol("upOptionalTest/local");
const lift = Symbol("upOptionalTest/lift");
const shown = Symbol("upOptionalTest/shown");
const count = Symbol("upOptionalTest/count");
const order = Symbol("upOptionalTest/order");
const result = Symbol("upOptionalTest/result");
const parent = Symbol("upOptionalTest/parent");
const total = Symbol("upOptionalTest/total");
declare module "@adobe/ecs" {
    interface Components {
        [world]: { type: Pose };
        [local]: { type: Pose };
        [lift]: { type: number };
        [shown]: { type: boolean };
        [count]: { type: I32 };
        [order]: { type: number };
        [result]: { type: number };
        [parent]: { type: Entity; reference: "owner" };
    }
    interface Resources {
        [total]: { type: number; reduce: "+" };
    }
}

/** Trees whose rows have every mix of the optional components, so parents and children are of any two archetypes. */
const seed = System.create(({ commands }) => {
    const placed: Entity[] = [];
    for (let i = 0; i < 96; i++) {
        const entity = commands.spawn([world, order, result])({ [world]: { position: [i, 1, -i], scale: 1 }, [order]: i, [result]: 0 });
        const mix = (i * 7) % 16;
        if (mix & 1) commands.add(entity, local, { position: [1, i, 0.5], scale: 1 + (i % 3) / 2 });
        if (mix & 2) commands.add(entity, lift, i % 5 === 0 ? NaN : i % 4);
        if (mix & 4) commands.add(entity, shown, i % 3 === 0);
        if (mix & 8) commands.add(entity, count, i - 40);
        const above = placed[Math.floor(i / 3)];
        if (i % 9 !== 0 && above !== undefined) commands.add(entity, parent, above);
        placed.push(entity);
    }
});
const nudge = System.create({ components: { with: [order], optional: [local] } }, row => {
    if (row[order] === 3 || row[order] === 40) row[order] += 0;
    if (row[local] !== undefined && row[order] % 10 === 1) row[local] = { position: [0, 0, 1], scale: 2 };
});

/** Each case's system as written and as a kernel, the same body. */
const cases = {
    "a transform hierarchy with groups": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [local] }, up: { through: parent } }, (row, { up }) => {
            const own = row[local];
            if (up !== null && own !== undefined) row[world] = { position: Vec3.add(up[world].position, Vec3.scale(own.position, up[world].scale)), scale: up[world].scale * own.scale };
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [local] }, up: { through: parent } }, (row, { up }) => {
            const own = row[local];
            if (up !== null && own !== undefined) row[world] = { position: Vec3.add(up[world].position, Vec3.scale(own.position, up[world].scale)), scale: up[world].scale * own.scale };
        }),
    },
    "groups giving their parent's on": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [local] }, up: { through: parent } }, (row, { up }) => {
            const own = row[local] ?? { position: [0, 0, 0], scale: 1 };
            if (up === null) row[world] = own;
            else row[world] = { position: Vec3.add(up[world].position, own.position), scale: up[world].scale * own.scale };
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [local] }, up: { through: parent } }, (row, { up }) => {
            const own = row[local] ?? { position: [0, 0, 0], scale: 1 };
            if (up === null) row[world] = own;
            else row[world] = { position: Vec3.add(up[world].position, own.position), scale: up[world].scale * own.scale };
        }),
    },
    "numbers and booleans in tests and fallbacks": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [lift, shown, count] }, up: { through: parent } }, (row, { up }) => {
            const by = row[lift];
            row[result] = (up?.[result] ?? 1) + (by ?? 10) + (row[shown] === undefined ? 100 : row[shown] ? 200 : 400) + (row[count] ?? 0) + (row[lift] ? 0.5 : 0.25);
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [lift, shown, count] }, up: { through: parent } }, (row, { up }) => {
            const by = row[lift];
            row[result] = (up?.[result] ?? 1) + (by ?? 10) + (row[shown] === undefined ? 100 : row[shown] ? 200 : 400) + (row[count] ?? 0) + (row[lift] ? 0.5 : 0.25);
        }),
    },
    "a let and an early return": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [lift, count] }, up: { through: parent } }, (row, { up }) => {
            let value = row[lift];
            if (row[order] % 2 === 0) value = row[count];
            if (value === undefined) return;
            row[result] = (up === null ? 0 : up[result]) + value;
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [lift, count] }, up: { through: parent } }, (row, { up }) => {
            let value = row[lift];
            if (row[order] % 2 === 0) value = row[count];
            if (value === undefined) return;
            row[result] = (up === null ? 0 : up[result]) + value;
        }),
    },
    "two components, tested apart": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [lift, count] }, up: { through: parent } }, (row, { up }) => {
            row[result] = (up?.[result] ?? 0) + ((row[lift] !== undefined ? row[count] : 1) ?? 5);
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [lift, count] }, up: { through: parent } }, (row, { up }) => {
            row[result] = (up?.[result] ?? 0) + ((row[lift] !== undefined ? row[count] : 1) ?? 5);
        }),
    },
    "writes where they're there": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [local, lift, count] }, up: { through: parent } }, (row, { up }) => {
            if (row[local] !== undefined && row[order] % 3 !== 0) row[local] = { position: [row[order], 2, 3], scale: 4 };
            if (row[lift] !== undefined) row[lift] = (up?.[result] ?? 0) + 1;
            if (row[count] === undefined) row[result] = -1;
            else { row[count] = row[count] * 2; row[result] = row[count]; }
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [local, lift, count] }, up: { through: parent } }, (row, { up }) => {
            if (row[local] !== undefined && row[order] % 3 !== 0) row[local] = { position: [row[order], 2, 3], scale: 4 };
            if (row[lift] !== undefined) row[lift] = (up?.[result] ?? 0) + 1;
            if (row[count] === undefined) row[result] = -1;
            else { row[count] = row[count] * 2; row[result] = row[count]; }
        }),
    },
    "a change filter": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [local, lift], changed: [order] }, up: { through: parent } }, (row, { up }) => {
            row[result] = (up?.[result] ?? 0) + 1 + (row[local]?.scale ?? 0) + (row[lift] ?? 0);
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [local, lift], changed: [order] }, up: { through: parent } }, (row, { up }) => {
            row[result] = (up?.[result] ?? 0) + 1 + (row[local]?.scale ?? 0) + (row[lift] ?? 0);
        }),
    },
    "a reduction": {
        written: System.create({ kernel: false, components: { with: [world, order, result], optional: [lift] }, up: { through: parent } }, (row, { up, reduce }) => {
            row[result] = (up?.[result] ?? 0) + 1;
            reduce[total](row[lift] !== undefined && row[order] % 5 !== 0 ? row[result] : 1);
        }),
        kernel: System.create({ kernel: true, components: { with: [world, order, result], optional: [lift] }, up: { through: parent } }, (row, { up, reduce }) => {
            row[result] = (up?.[result] ?? 0) + 1;
            reduce[total](row[lift] !== undefined && row[order] % 5 !== 0 ? row[result] : 1);
        }),
    },
};

let rows: unknown[] = [];
const read = System.create({ readonly: true, components: { with: [world, order, result], optional: [local, lift, shown, count] } }, row => {
    rows.push([row[order], row[world], row[result], row[local], String(row[lift]), row[shown], row[count]]);
});
const readTotal = System.create({ readonly: true }, ({ resources }) => resources[total]);
const seen: number[] = [];
const watch = System.create({ readonly: true, components: { with: [order, lift], changed: [lift] } }, row => { seen.push(row[order]); });

const after = async (system: System<void>, wasm: boolean) => {
    await using ecs = createWorld({ [workers]: 0 }, { wasm });
    await ecs.run(seed);
    await ecs.run(watch);
    await ecs.run(system);
    await ecs.run(nudge);
    seen.length = 0;
    await ecs.run(system);
    await ecs.run(watch);
    rows = [];
    await ecs.run(read);
    return [...rows.map(row => JSON.stringify(row)).sort(), JSON.stringify(await ecs.run(readTotal)), [...seen].sort((a, b) => a - b).join()];
};

const wasmOf = async (system: System<void>) => {
    const description = kernelOf(system);
    const definition = definitionOf(system);
    if (definition?.kind !== "system" || description === undefined) throw new Error("not a kernel");
    return bindKernel(createState(), definition, description).generateWasm();
};

/** Assigns the optional component whether or not the entity has it, which fails the system where it doesn't. */
const assign = System.create({ kernel: true, components: { with: [order], optional: [lift] }, up: { through: parent } }, (row, { up }) => {
    row[lift] = up === null ? 1 : 2;
});

const byOrder = Index.create({ key: [order], sorted: true });
const inOrder = System.create({ kernel: true, components: { with: [result], optional: [lift] }, order: byOrder }, row => { row[result] = row[lift] ?? -1; });

describe("optional components in kernels with up", () => {
    it.each(Object.entries(cases))("%s: as the body as written, in the JS kernel and in WASM", async (_, { written, kernel }) => {
        expect(await wasmOf(kernel)).not.toBeNull();
        const expected = await after(written, false);
        expect(await after(kernel, false)).toEqual(expected);
        expect(await after(kernel, true)).toEqual(expected);
    });

    it("test a component's presence once for all its leaves", () => {
        const program = JSON.stringify(kernelOf(cases["a transform hierarchy with groups"].kernel)?.program);
        expect(program.match(/"present"/g)).toHaveLength(1);
    });

    it("have no WASM where one may be assigned to an entity lacking it, which fails the system", async () => {
        expect(await wasmOf(assign)).toBeNull();
        await using ecs = createWorld({ [workers]: 0 });
        await ecs.run(seed);
        const { failures } = await runReported(ecs, assign);
        expect(failures.map(failure => failure.message)).toEqual([`An entity lacks "upOptionalTest/lift", optional in its system: add it with commands.add rather than assigning it.`]);
    });

    it("run as a JS kernel in an index's order", async () => {
        expect(await wasmOf(inOrder)).toBeNull();
    });
});

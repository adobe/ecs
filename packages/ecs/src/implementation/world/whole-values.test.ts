// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, type F32, type Vec3 } from "../../index.js";
import { definitionOf } from "../../interface/registry/index.js";
import { kernelOf } from "./attach-kernel.js";
import { createWorld } from "./create.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";
import { element, less, marked, offset, origin, same, type Marked, type Pose } from "./whole-values.test-helper.js";

const pose = Symbol("wholeValuesTest/pose");
const other = Symbol("wholeValuesTest/other");
const local = Symbol("wholeValuesTest/local");
const copied = Symbol("wholeValuesTest/copied");
const order = Symbol("wholeValuesTest/order");
const parent = Symbol("wholeValuesTest/parent");
const points = Symbol("wholeValuesTest/points");
const total = Symbol("wholeValuesTest/total");
declare module "@adobe/ecs" {
    interface Components {
        [pose]: { type: Pose };
        [other]: { type: Pose };
        [local]: { type: Pose };
        [copied]: { type: Marked };
        [order]: { type: F32 };
        [parent]: { type: Entity; reference: "owner" };
        [points]: { type: readonly Vec3[] };
    }
    interface Resources {
        [total]: { type: Pose; reduce: "+" };
    }
}

const all = [pose, other, marked, copied, order, points] as const;
const seed = System.create(({ commands }) => {
    let last = Entity.none;
    for (let i = 0; i < 9; i++) {
        const placed = commands.spawn([...all])({
            [pose]: { position: [0, 0, 0], scale: 0 }, [other]: { position: [i, i + 1, i + 2], scale: i / 2 }, [order]: i, [points]: [[i, 1, 2], [3, i, 5], [6, 7, i]],
            [marked]: { flags: { on: i % 2 === 0, count: i - 4 }, scale: -i, position: [9, 8, i] }, [copied]: { flags: { on: false, count: 0 }, scale: 0, position: [0, 0, 0] },
        });
        if (i % 2 === 1) commands.add(placed, local, { position: [i * 10, 0, 1], scale: 2 });
        if (i % 3 !== 0) commands.add(placed, parent, last);
        last = placed;
    }
});

/** Each case's system as written and as a kernel, the same body, and whether it has WASM. */
const cases = {
    "a component to one of its type, and one with other fields": {
        written: System.create({ kernel: false, components: { with: all } }, row => {
            row[pose] = row[other];
            row[copied] = row[marked];
            row[other] = row[marked];
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, row => {
            row[pose] = row[other];
            row[copied] = row[marked];
            row[other] = row[marked];
        }),
        wasm: true,
    },
    "a member held by a const, in a struct literal": {
        written: System.create({ kernel: false, components: { with: all } }, row => {
            const { position } = row[marked];
            const held = { scale: row[order], position };
            row[pose] = held;
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, row => {
            const { position } = row[marked];
            const held = { scale: row[order], position };
            row[pose] = held;
        }),
        wasm: true,
    },
    "the parent's": {
        written: System.create({ kernel: false, components: { with: all }, up: { through: parent } }, (row, { up }) => {
            if (up !== null) row[pose] = up[marked];
            else row[pose] = up?.[other] ?? row[other];
        }),
        kernel: System.create({ kernel: true, components: { with: all }, up: { through: parent } }, (row, { up }) => {
            if (up !== null) row[pose] = up[marked];
            else row[pose] = up?.[other] ?? row[other];
        }),
        wasm: true,
    },
    "a let, a branch and a helper's result": {
        written: System.create({ kernel: false, components: { with: all, optional: [local] } }, row => {
            let chosen = row[order] > 4 ? row[other] : row[marked];
            if (row[order] === 6) chosen = same(row[marked]);
            row[pose] = same(chosen);
            const own = row[local];
            if (own) row[other] = own;
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local] } }, row => {
            let chosen = row[order] > 4 ? row[other] : row[marked];
            if (row[order] === 6) chosen = same(row[marked]);
            row[pose] = same(chosen);
            const own = row[local];
            if (own) row[other] = own;
        }),
        wasm: true,
    },
    "an optional component in tests and fallbacks": {
        written: System.create({ kernel: false, components: { with: all, optional: [local] } }, row => {
            row[pose] = row[local] || row[other];
            const own = row[local];
            row[other] = { position: row[marked].position, scale: (own && own.scale) ?? (!own ? 5 : 6) };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local] } }, row => {
            row[pose] = row[local] || row[other];
            const own = row[local];
            row[other] = { position: row[marked].position, scale: (own && own.scale) ?? (!own ? 5 : 6) };
        }),
        wasm: true,
    },
    "what a lookup finds": {
        written: System.create({ kernel: false, components: { with: all, optional: [parent] }, lookup: { above: { with: [other, marked] } } }, (row, { lookup }) => {
            const above = lookup.above(row[parent] ?? Entity.none);
            if (above !== null) row[pose] = above[marked];
            else row[pose] = lookup.above(row.entity)?.[other] ?? row[other];
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [parent] }, lookup: { above: { with: [other, marked] } } }, (row, { lookup }) => {
            const above = lookup.above(row[parent] ?? Entity.none);
            if (above !== null) row[pose] = above[marked];
            else row[pose] = lookup.above(row.entity)?.[other] ?? row[other];
        }),
        wasm: true,
    },
    "resources, to a helper and to a component": {
        written: System.create({ kernel: false, components: { with: all } }, (row, { resources }) => {
            const held = resources[origin];
            row[pose] = row[order] > 4 ? held : { scale: less(resources[offset], row[order]), position: resources[offset] };
            row[other] = { position: same(resources[origin]).position, scale: element(resources[offset], row[order]) + element(row[marked].position, 1) };
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, (row, { resources }) => {
            const held = resources[origin];
            row[pose] = row[order] > 4 ? held : { scale: less(resources[offset], row[order]), position: resources[offset] };
            row[other] = { position: same(resources[origin]).position, scale: element(resources[offset], row[order]) + element(row[marked].position, 1) };
        }),
        wasm: true,
    },
    "elements of an array": {
        written: System.create({ kernel: false, components: { with: all } }, row => {
            row[points][0] = row[points][1];
            row[points][2] = row[marked].position;
            for (let i = 0; i + 1 < row[points].length; i++) row[points][i] = row[points][i + 1];
            row[pose] = { position: row[points][0], scale: row[points][1][2] };
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, row => {
            row[points][0] = row[points][1];
            row[points][2] = row[marked].position;
            for (let i = 0; i + 1 < row[points].length; i++) row[points][i] = row[points][i + 1];
            row[pose] = { position: row[points][0], scale: row[points][1][2] };
        }),
        wasm: true,
    },
    "a reduced resource": {
        written: System.create({ kernel: false, components: { with: all } }, (row, { reduce }) => {
            reduce[total](row[marked]);
            row[pose] = row[marked];
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, (row, { reduce }) => {
            reduce[total](row[marked]);
            row[pose] = row[marked];
        }),
        wasm: true,
    },
    "commands' values": {
        written: System.create({ kernel: false, components: { with: all, not: [local] } }, (row, { commands }) => {
            commands.add(row.entity, local, row[marked]);
            commands.spawn([local, pose])({ [local]: row[other], [pose]: { position: row[marked].position, scale: 1 } });
        }),
        kernel: System.create({ kernel: true, components: { with: all, not: [local] } }, (row, { commands }) => {
            commands.add(row.entity, local, row[marked]);
            commands.spawn([local, pose])({ [local]: row[other], [pose]: { position: row[marked].position, scale: 1 } });
        }),
        wasm: false,
    },
};

let rows: unknown[] = [];
const read = System.create({ readonly: true, components: { with: [pose], optional: [other, copied, local, points, order] } }, row => {
    rows.push([row[order], row[pose], row[other], row[copied], row[local], row[points]?.map(point => [...point])]);
});
const readTotal = System.create({ readonly: true }, ({ resources }) => resources[total]);

const after = async (system: (typeof cases)[keyof typeof cases]["written"], wasm: boolean) => {
    await using world = createWorld({ [workers]: 0 }, { wasm });
    await world.run(seed);
    await world.run(system);
    rows = [];
    await world.run(read);
    return [...rows.map(row => JSON.stringify(row)).sort(), JSON.stringify(await world.run(readTotal))];
};

describe("tuples and structs used whole in kernels", () => {
    it.each(Object.entries(cases))("copy %s as the body as written does, in the JS kernel and WASM", async (_, { written, kernel, wasm }) => {
        const description = kernelOf(kernel);
        const definition = definitionOf(kernel);
        if (definition?.kind !== "system" || description === undefined) throw new Error("not a kernel");
        expect(await bindKernel(createState(), definition, description).generateWasm() !== null).toBe(wasm);
        const expected = await after(written, false);
        expect(await after(kernel, false)).toEqual(expected);
        expect(await after(kernel, true)).toEqual(expected);
    });
});

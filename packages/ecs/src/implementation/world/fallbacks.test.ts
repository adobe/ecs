// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, Index, System, Vec3, workers, type F32 } from "../../index.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld } from "./create.js";
import { kernelOf } from "./attach-kernel.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";
import { definitionOf } from "../../interface/registry/index.js";
import { count } from "./reads.test-helper.js";
import { base, chosen, flagged, Kinds, local, none, scaled, score, speed, total, world } from "./fallbacks.test-helper.js";
import * as Lists from "./fallbacks.test-helper.js";

const parent = Symbol("fallbacksTest/parent");
const order = Symbol("fallbacksTest/order");
const points = Symbol("fallbacksTest/points");
const samples = Symbol("fallbacksTest/samples");
declare module "@adobe/ecs" {
    interface Components {
        [parent]: { type: Entity; reference: "owner" };
        [order]: { type: F32 };
        [points]: { type: readonly Vec3[] };
        [samples]: { type: readonly F32[] };
    }
}
const byOrder = Index.create({ with: [base], key: [order], unique: true });

const zero = { position: [0, 0, 0], scale: 0 } as const;
/** A chain of parents, every other row with a `local`, every third with a `speed`, one of them 0. */
const seed = System.create(({ commands }) => {
    let last = Entity.none;
    for (let i = 0; i < 12; i++) {
        const placed = commands.spawn([world, base, score, order, points, samples])({
            [world]: zero, [base]: { position: [i, i, i], scale: i }, [score]: i, [order]: i, [points]: [[i, 1, 2], [3, 4, i]], [samples]: [i, 0, NaN, 8],
        });
        if (i % 2 === 1) commands.add(placed, local, { position: [i * 10, 0, 1], scale: 2 });
        if (i % 3 === 0) commands.add(placed, speed, i);
        if (i % 4 < 2) commands.add(placed, flagged, i % 4 === 0);
        if (i % 4 !== 0) commands.add(placed, parent, last);
        last = placed;
    }
});

const all = [world, base, score, order, points, samples] as const;

/** Each case's system as written and as a kernel, the same body, and whether it has WASM: not where its input may lack a value, or it uses null. */
const cases = {
    "an optional struct": {
        written: System.create({ kernel: false, components: { with: all, optional: [local] } }, row => {
            const own = row[local] ?? none;
            row[world] = { position: Vec3.add(own.position, [1, 1, 1]), scale: own.scale };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local] } }, row => {
            const own = row[local] ?? none;
            row[world] = { position: Vec3.add(own.position, [1, 1, 1]), scale: own.scale };
        }),
        wasm: true,
    },
    "an optional struct held first, its member, and a scalar": {
        written: System.create({ kernel: false, components: { with: all, optional: [local, speed] } }, row => {
            const held = row[local];
            const [x, y, z] = held?.position ?? none.position;
            row[world] = { position: [x, y, z], scale: (held ?? zero).scale };
            row[score] = row[speed] ?? -1;
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local, speed] } }, row => {
            const held = row[local];
            const [x, y, z] = held?.position ?? none.position;
            row[world] = { position: [x, y, z], scale: (held ?? zero).scale };
            row[score] = row[speed] ?? -1;
        }),
        wasm: true,
    },
    "one component for another": {
        written: System.create({ kernel: false, components: { with: all, optional: [local, speed] } }, row => {
            const own = row[local] ?? row[base];
            row[world] = { position: [own.position[0], own.position[1], own.position[2]], scale: own.scale };
            row[score] = row[speed] ?? row[order];
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local, speed] } }, row => {
            const own = row[local] ?? row[base];
            row[world] = { position: [own.position[0], own.position[1], own.position[2]], scale: own.scale };
            row[score] = row[speed] ?? row[order];
        }),
        wasm: true,
    },
    "a let assigned after it was tested": {
        written: System.create({ kernel: false, components: { with: all, optional: [local] } }, row => {
            let own = row[local];
            if (own === undefined) own = { position: [5, 5, 5], scale: 6 };
            else if (row[order] > 5) own = undefined;
            if (own !== undefined) row[score] = own.scale;
            const last = own ?? none;
            row[world] = { position: last.position, scale: last.scale };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local] } }, row => {
            let own = row[local];
            if (own === undefined) own = { position: [5, 5, 5], scale: 6 };
            else if (row[order] > 5) own = undefined;
            if (own !== undefined) row[score] = own.scale;
            const last = own ?? none;
            row[world] = { position: [last.position[0], last.position[1], last.position[2]], scale: last.scale };
        }),
        wasm: true,
    },
    "what a lookup by entity finds": {
        written: System.create({ kernel: false, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [speed, local] } } }, (row, { lookup }) => {
            const found = lookup.other(row[parent] ?? row.entity);
            const { position, scale } = lookup.other(row[parent] ?? Entity.none)?.[base] ?? none;
            const theirs = found?.[local] ?? none;
            row[world] = { position: [position[0], position[1], theirs.position[2]], scale: scale + theirs.scale };
            row[score] = found?.[speed] ?? -5;
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [speed, local] } } }, (row, { lookup }) => {
            const found = lookup.other(row[parent] ?? row.entity);
            const { position, scale } = lookup.other(row[parent] ?? Entity.none)?.[base] ?? none;
            const theirs = found?.[local] ?? none;
            row[world] = { position: [position[0], position[1], theirs.position[2]], scale: scale + theirs.scale };
            row[score] = found?.[speed] ?? -5;
        }),
        wasm: true,
    },
    "one lookup's result for another's": {
        written: System.create({ kernel: false, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [speed, local] } } }, (row, { lookup }) => {
            const above = lookup.other(row[parent] ?? Entity.none);
            const placed = above?.[local] ?? lookup.other(row[order] > 6 ? row.entity : Entity.none)?.[base] ?? none;
            row[world] = { position: [placed.position[0], placed.position[1], placed.position[2]], scale: placed.scale };
            row[score] = above?.[speed] ?? lookup.other(row.entity)?.[speed] ?? -7;
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [speed, local] } } }, (row, { lookup }) => {
            const above = lookup.other(row[parent] ?? Entity.none);
            const placed = above?.[local] ?? lookup.other(row[order] > 6 ? row.entity : Entity.none)?.[base] ?? none;
            row[world] = { position: [placed.position[0], placed.position[1], placed.position[2]], scale: placed.scale };
            row[score] = above?.[speed] ?? lookup.other(row.entity)?.[speed] ?? -7;
        }),
        wasm: true,
    },
    "what a lookup through an index finds": {
        written: System.create({ kernel: false, components: { with: all }, lookup: { at: { index: byOrder, read: [base] } } }, (row, { lookup }) => {
            const next = lookup.at(row[order] + 4)?.[base] ?? none;
            row[world] = { position: [next.position[0], next.position[1], next.position[2]], scale: next.scale };
            row[score] = lookup.at(row[order] + 6)?.[base].scale ?? -3;
        }),
        kernel: System.create({ kernel: true, components: { with: all }, lookup: { at: { index: byOrder, read: [base] } } }, (row, { lookup }) => {
            const next = lookup.at(row[order] + 4)?.[base] ?? none;
            row[world] = { position: [next.position[0], next.position[1], next.position[2]], scale: next.scale };
            row[score] = lookup.at(row[order] + 6)?.[base].scale ?? -3;
        }),
        wasm: true,
    },
    "the parent's": {
        written: System.create({ kernel: false, components: { with: all }, up: { through: parent } }, (row, { up }) => {
            const above = up?.[world] ?? none;
            row[world] = { position: Vec3.add(above.position, row[base].position), scale: above.scale + 1 };
            row[score] = up?.[score] ?? 100;
        }),
        kernel: System.create({ kernel: true, components: { with: all }, up: { through: parent } }, (row, { up }) => {
            const above = up?.[world] ?? none;
            row[world] = { position: Vec3.add(above.position, row[base].position), scale: above.scale + 1 };
            row[score] = up?.[score] ?? 100;
        }),
        wasm: true,
    },
    "an array's element": {
        written: System.create({ kernel: false, components: { with: all } }, row => {
            const point = row[points][row[order] / 2] ?? none.position;
            row[world] = { position: [point[0], point[1], point[2]], scale: (row[points][row[order] - 1] ?? [8, 8, 8])[0] };
            row[score] = row[samples][row[order] - 2] ?? 5;
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, row => {
            const point = row[points][row[order] / 2] ?? none.position;
            row[world] = { position: [point[0], point[1], point[2]], scale: (row[points][row[order] - 1] ?? [8, 8, 8])[0] };
            row[score] = row[samples][row[order] - 2] ?? 5;
        }),
        wasm: true,
    },
    "two optional components, one only tested for truth": {
        written: System.create({ kernel: false, components: { with: all, optional: [flagged, speed] } }, row => {
            row[score] = (row[flagged] ? 5 : 1) + (row[speed] ?? 3);
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [flagged, speed] } }, row => {
            row[score] = (row[flagged] ? 5 : 1) + (row[speed] ?? 3);
        }),
        wasm: true,
    },
    "a let given undefined, null and a number": {
        written: System.create({ kernel: false, components: { with: all, optional: [local, speed] } }, row => {
            let own = row[local];
            if (row[order] > 4) own = undefined;
            let quick: number | null | undefined = row[speed];
            if (row[order] > 8) quick = null;
            let held: number | null | undefined = row[speed];
            held = row[order] > 5 ? null : 1;
            row[score] = (own?.scale || 100) + (quick || 1000) + scaled(row[order], quick === null ? 7 : quick) + (held === undefined ? 0.5 : 0.25);
            row[world] = { position: [own === undefined ? 1 : 2, quick === undefined ? 1 : 2, quick == null ? 1 : 2], scale: (own ?? none).scale };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local, speed] } }, row => {
            let own = row[local];
            if (row[order] > 4) own = undefined;
            let quick: number | null | undefined = row[speed];
            if (row[order] > 8) quick = null;
            let held: number | null | undefined = row[speed];
            held = row[order] > 5 ? null : 1;
            row[score] = (own?.scale || 100) + (quick || 1000) + scaled(row[order], quick === null ? 7 : quick) + (held === undefined ? 0.5 : 0.25);
            row[world] = { position: [own === undefined ? 1 : 2, quick === undefined ? 1 : 2, quick == null ? 1 : 2], scale: (own ?? none).scale };
        }),
        wasm: false,
    },
    "a let assigned what another lookup finds": {
        written: System.create({ kernel: false, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [local] } } }, (row, { lookup }) => {
            let v = lookup.other(row[parent] ?? Entity.none)?.[local] ?? lookup.other(row.entity)?.[base];
            const first = (v ?? none).scale;
            if (row[order] > 3) v = lookup.other(row[parent] ?? Entity.none)?.[base];
            row[score] = first + (v ?? none).scale * 100;
            row[world] = { position: [(v ?? none).position[0], 0, 0], scale: v === undefined ? 1 : 2 };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [parent] }, lookup: { other: { with: [base], optional: [local] } } }, (row, { lookup }) => {
            let v = lookup.other(row[parent] ?? Entity.none)?.[local] ?? lookup.other(row.entity)?.[base];
            const first = (v ?? none).scale;
            if (row[order] > 3) v = lookup.other(row[parent] ?? Entity.none)?.[base];
            row[score] = first + (v ?? none).scale * 100;
            row[world] = { position: [(v ?? none).position[0], 0, 0], scale: v === undefined ? 1 : 2 };
        }),
        wasm: true,
    },
    "an array's element past a local, a branch or another": {
        written: System.create({ kernel: false, components: { with: all } }, row => {
            const values = row[samples];
            const at = row[order];
            const held = values[at];
            row[score] = (values[at + 1] ?? values[at - 2] ?? 5) + (held ?? 50) + (row[points][at]?.[0] ?? 500);
            row[world] = { position: [values[at] === values[at + 1] ? 1 : 2, values[0] === values[9] ? 1 : 2, scaled(1, values[at])], scale: ((at > 5 ? values[9] : 3) ?? 1) };
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, row => {
            const values = row[samples];
            const at = row[order];
            const held = values[at];
            row[score] = (values[at + 1] ?? values[at - 2] ?? 5) + (held ?? 50) + (row[points][at]?.[0] ?? 500);
            row[world] = { position: [values[at] === values[at + 1] ? 1 : 2, values[0] === values[9] ? 1 : 2, scaled(1, values[at])], scale: ((at > 5 ? values[9] : 3) ?? 1) };
        }),
        wasm: true,
    },
    "an undefined argument the helper reads fields of": {
        written: System.create({ kernel: false, components: { with: all, optional: [local] } }, row => {
            row[score] = chosen(undefined) + chosen(row[local]) * 10 + chosen(none, undefined) * 100;
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [local] } }, row => {
            row[score] = chosen(undefined) + chosen(row[local]) * 10 + chosen(none, undefined) * 100;
        }),
        wasm: true,
    },
    "defaults of a helper of another module": {
        written: System.create({ kernel: false, components: { with: all, optional: [speed] } }, row => {
            row[score] = scaled(row[order]) + scaled(row[order], undefined, 1) + scaled(row[order], row[speed]) + scaled(row[order], 2) + scaled(row[order], 0, row[speed]);
            row[world] = { position: [total(), total({ position: [row[order]] }), total(undefined)], scale: total(row[base]) };
        }),
        kernel: System.create({ kernel: true, components: { with: all, optional: [speed] } }, row => {
            row[score] = scaled(row[order]) + scaled(row[order], undefined, 1) + scaled(row[order], row[speed]) + scaled(row[order], 2) + scaled(row[order], 0, row[speed]);
            row[world] = { position: [total(), total({ position: [row[order]] }), total(undefined)], scale: total(row[base]) };
        }),
        wasm: true,
    },
    "the input's": {
        written: System.create({ kernel: false, components: { with: all } }, (row, _context, input: { readonly by?: F32; readonly placed?: Lists.Placement }) => {
            const placed = input.placed ?? none;
            row[score] = scaled(row[order], input.by) + (input.by ?? 50);
            row[world] = { position: [placed.position[0], 0, 0], scale: placed.scale };
        }),
        kernel: System.create({ kernel: true, components: { with: all } }, (row, _context, input: { readonly by?: F32; readonly placed?: Lists.Placement }) => {
            const placed = input.placed ?? none;
            row[score] = scaled(row[order], input.by) + (input.by ?? 50);
            row[world] = { position: [placed.position[0], 0, 0], scale: placed.scale };
        }),
        wasm: false,
    },
};

/** An input whose fields' defaults the body gives. */
const tuned = System.create({ kernel: true, components: { with: [score] } }, (row, _context, { by = 3, more = by * 2 }: { readonly by?: F32; readonly more?: F32 }) => {
    row[score] = by + more * 10;
});
const scores: number[] = [];
const readScore = System.create({ readonly: true, components: { with: [score] } }, row => { scores.push(row[score]); });

let rows: (readonly [number, number, Lists.Placement])[] = [];
const read = System.create({ readonly: true, components: { with: [world, score, order] } }, row => { rows.push([row[order], row[score], row[world]]); });

/** Each row's order, score and world after a system ran twice, by order. */
const after = async (system: (typeof cases)[keyof typeof cases]["written"], wasm: boolean, input: { readonly by?: F32; readonly placed?: Lists.Placement }) => {
    await using ecs = createWorld({ [workers]: 0 }, { wasm });
    await ecs.run(seed);
    await ecs.run(system, input);
    await ecs.run(system, input);
    rows = [];
    await ecs.run(read);
    return rows.sort((a, b) => a[0] - b[0]);
};

describe("fallbacks and defaults in kernels", () => {
    it.each(Object.entries(cases))("give for %s what the body as written does, in the JS kernel and WASM", async (_, { written, kernel, wasm }) => {
        expect(kernelOf(written)).toBeUndefined();
        const description = kernelOf(kernel);
        const definition = definitionOf(kernel);
        if (definition?.kind !== "system" || description === undefined) throw new Error("not a kernel");
        // Binding a lookup through an index takes a world's index, so its WASM shows only in what it gives.
        if (definition.declaration.lookup?.["at"] !== undefined) expect(description.program).not.toBeNull();
        else expect(await bindKernel(createState(), definition, description).generateWasm() !== null).toBe(wasm);
        for (const input of [{}, { by: 2, placed: { position: [9, 9, 9], scale: 7 } }] as const) {
            const expected = await after(written, false, input);
            expect(new Set(expected.map(([, , placed]) => JSON.stringify(placed))).size + new Set(expected.map(([, value]) => value)).size).toBeGreaterThan(2);
            expect(await after(kernel, false, input)).toEqual(expected);
            expect(await after(kernel, true, input)).toEqual(expected);
        }
    });
});

const Local = { Marked: { keys: [score] } } as const;
const emit = System.create({ kernel: true, components: { with: Kinds.Placed.components, not: [speed] } }, (row, { commands }) => {
    commands.spawn(Kinds.Moving.components)({ [score]: row[score] + 1, [speed]: 2, [world]: none });
    commands.spawn(Lists.Kinds.Moving.components)({ [score]: -1, [speed]: 0, [world]: none });
    commands.remove(row.entity, Local.Marked.keys);
});
const start = System.create(({ commands }) => { commands.spawn(Kinds.Placed.components)({ [score]: 5, [world]: none }); });

/** A component that may be null, an object no kernel reads. */
const note = Symbol("fallbacksTest/note");
declare module "@adobe/ecs" {
    interface Components {
        [note]: { type: { readonly text: string } | null };
    }
}
const untested = System.create({ components: { with: [note, score] } }, row => { row[score] = row[note] == null ? 1 : 2; });
const unread = System.create({ components: { with: [note, score] } }, row => { row[score] = (row[note] ?? null) === null ? 1 : 2; });

it("leaves a body testing an object that may be null as written", () => {
    for (const system of [untested, unread]) expect(kernelOf(system)).toBeUndefined();
});

describe("defaults of a kernel's input", () => {
    it.each([true, false])("are taken where it lacks a field, with WASM %s", async wasm => {
        await using ecs = createWorld({ [workers]: 0 }, { wasm });
        await ecs.run(start);
        const scoreNow = async () => {
            await ecs.run(readScore);
            return scores.splice(0);
        };
        await ecs.run(tuned, {});
        expect(await scoreNow()).toEqual([63]);
        await ecs.run(tuned, { by: 1 });
        expect(await scoreNow()).toEqual([21]);
    });
});

describe("lists held by objects in kernels", () => {
    it("declare, spawn and remove through them, whatever module declares them and however they spread", async () => {
        await using ecs = createWorld({ [workers]: 0 });
        await ecs.run(start);
        await ecs.run(emit);
        expect(await count(ecs, Query.create({ with: Kinds.Moving.components }))).toBe(2);
        expect(await count(ecs, Query.create({ with: [world], not: [score] }))).toBe(1);
        const found: number[] = [];
        await ecs.run(System.create({ readonly: true, components: { with: [score, speed] } }, row => { found.push(row[score], row[speed]); }));
        expect(found.sort((a, b) => a - b)).toEqual([-1, 0, 2, 6]);
    });
});

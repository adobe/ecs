// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Index, System, workers, type Entity, type F32, type Vec4 } from "../../index.js";
import { createWorld } from "./create.js";
import { expressionKey } from "./expression-key.js";

type Placed = { readonly position: readonly [F32, F32, F32]; readonly scale: F32 };
const order = Symbol("exactNumbersTest/order");
const zeros = Symbol("exactNumbersTest/zeros");
const infinities = Symbol("exactNumbersTest/infinities");
const missing = Symbol("exactNumbersTest/missing");
const spread = Symbol("exactNumbersTest/spread");
const up = Symbol("exactNumbersTest/up");
const down = Symbol("exactNumbersTest/down");
const cell = Symbol("exactNumbersTest/cell");
declare module "@adobe/ecs" {
    interface Components {
        [order]: { type: F32 };
        [zeros]: { type: Placed };
        [infinities]: { type: Placed };
        [missing]: { type: Placed };
        [spread]: { type: Vec4 };
        [up]: { type: F32 };
        [down]: { type: F32 };
        [cell]: { type: { readonly at: number | null } | null };
    }
}

const none: Placed = { position: [7, 7, 7], scale: 7 };
const seed = System.create(({ commands }) => {
    for (let i = 1; i < 10; i++) commands.spawn([order, zeros, infinities, missing, spread, up, down])({ [order]: i, [zeros]: none, [infinities]: none, [missing]: none, [spread]: [i, 1, 2, 3], [up]: 1, [down]: 1 });
});
const all = [order, zeros, infinities, missing, spread, up, down] as const;
type Input = { readonly by: F32 };
const written = System.create({ kernel: false, components: { with: all } }, row => {
    row[zeros] = { position: [0, 0, 0], scale: -0 };
    row[infinities] = { position: [Infinity, Infinity, Infinity], scale: -Infinity };
    row[missing] = { position: [NaN, NaN, NaN], scale: Infinity };
    const [x, y, z, w] = row[spread];
    const o = row[order];
    row[spread] = [x * (o * Infinity) + o * -Infinity, y * (o * Infinity) + o * -Infinity, z * (o * Infinity) + o * -Infinity, w * (o * Infinity) + o * -Infinity];
});
const shiftWritten = System.create({ kernel: false, components: { with: [up, down] } }, (row, _context, input: Input) => {
    row[up] = row[up] + input.by * Infinity;
    row[down] = row[down] + input.by * -Infinity;
});
const shiftCompiled = System.create({ kernel: true, components: { with: [up, down] } }, (row, _context, input: Input) => {
    row[up] = row[up] + input.by * Infinity;
    row[down] = row[down] + input.by * -Infinity;
});
const compiled = System.create({ kernel: true, components: { with: all } }, row => {
    row[zeros] = { position: [0, 0, 0], scale: -0 };
    row[infinities] = { position: [Infinity, Infinity, Infinity], scale: -Infinity };
    row[missing] = { position: [NaN, NaN, NaN], scale: Infinity };
    const [x, y, z, w] = row[spread];
    const o = row[order];
    row[spread] = [x * (o * Infinity) + o * -Infinity, y * (o * Infinity) + o * -Infinity, z * (o * Infinity) + o * -Infinity, w * (o * Infinity) + o * -Infinity];
});
let rows: { readonly [name: string]: unknown }[] = [];
const read = System.create({ readonly: true, components: { with: all } }, row => {
    rows.push({ order: row[order], zeros: row[zeros], infinities: row[infinities], missing: row[missing], spread: row[spread], up: row[up], down: row[down] });
});

const after = async (system: typeof written, shift: typeof shiftWritten, wasm: boolean) => {
    await using world = createWorld({ [workers]: 0 }, { wasm });
    await world.run(seed);
    await world.run(system);
    await world.run(shift, { by: 2 });
    rows = [];
    await world.run(read);
    return rows.sort((a, b) => Number(a.order) - Number(b.order));
};

describe("numbers alike but for a sign of zero, an infinity or NaN", () => {
    it("have keys of their own", () => {
        const keys = [0, -0, NaN, Infinity, -Infinity, null, "NaN"].map(value => expressionKey({ kind: "number", value }));
        expect(new Set(keys).size).toBe(keys.length);
        expect(expressionKey({ kind: "math", arguments: [1, true, "a"] })).toBe(expressionKey({ kind: "math", arguments: [1, true, "a"] }));
    });

    it("are stored apart by WASM, in lanes of one value, spread over a row's and shared by every row", async () => {
        const expected = await after(written, shiftWritten, false);
        expect(expected[0]).toMatchObject({ zeros: { scale: -0 }, infinities: { scale: -Infinity }, spread: [NaN, NaN, NaN, NaN], up: Infinity, down: -Infinity });
        expect(await after(compiled, shiftCompiled, false)).toEqual(expected);
        expect(await after(compiled, shiftCompiled, true)).toEqual(expected);
    });

    it("are different keys inside an index's object part, but for the sign of zero", async () => {
        const at = [NaN, Infinity, -Infinity, null, 0];
        const entities: Entity[] = [];
        const place = System.create(({ commands }) => { for (const value of at) entities.push(commands.spawn([cell])({ [cell]: { at: value } })); });
        const found: (readonly Entity[])[] = [];
        const look = System.create({ readonly: true, lookup: { cells: { index: byCell } } }, ({ lookup }) => {
            for (const value of [...at, -0]) {
                const list = lookup.cells({ at: value });
                found.push(Array.from({ length: list.length }, (_, k) => list.at(k).entity));
            }
        });
        await using world = createWorld({ [workers]: 0 });
        await world.run(place);
        await world.run(look);
        expect(found).toEqual([...entities, entities[4]].map(entity => [entity]));
    });
});
const byCell = Index.create({ key: [cell] });

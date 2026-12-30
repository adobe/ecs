// © 2026 Adobe. MIT License. See /LICENSE for details.
import { beforeEach, describe, expect, it } from "vitest";
import { System, type F32 } from "../../index.js";
import { workers } from "../../interface/resources/workers.js";
import { createWorld } from "./create.js";

const weights = Symbol();
const bodies = Symbol();
const spectrum = Symbol();

type Body = { readonly mass: F32; readonly at: readonly [F32, F32] };

declare module "@adobe/ecs" {
    export interface Components {
        [weights]: { type: readonly F32[] };
        [bodies]: { type: readonly Body[] };
    }
    export interface Resources {
        [spectrum]: { type: readonly F32[]; default: [1, 2] };
    }
}

const kept: unknown[] = [];

const spawn = System.create({}, ({ commands }) => {
    commands.spawn([weights, bodies])({ [weights]: [3, 20, 1], [bodies]: [{ mass: 1, at: [2, 3] }, { mass: 4, at: [5, 6] }] });
});

/** Copies a module's function makes of the array it's passed. */
const keepCopy = (values: readonly F32[]): void => { kept.push(Array.from(values)); };

/** Copies kept by a system that then writes what they're of: each form a failure's message or the guide gives. */
const copyThenWrite = System.create({ components: { with: [weights, bodies] } }, (row, { resources }) => {
    const values = row[weights];
    const structs = row[bodies];
    kept.push(
        Array.from(row[weights]), Array.from(values), [...values], Array.from(values, (value, index) => value * 10 + index),
        Array.from(values, value => value + values.length), Array.from(resources[spectrum]),
        Array.from(structs), [...structs], Array.from(row[bodies], (body, index) => body.mass + index),
    );
    keepCopy(values);
    const held = Array.from(values);
    const heldStructs = Array.from(structs);
    kept.push(() => [held[0], heldStructs[0].mass, heldStructs[0].at[1]]);
    values[0] = 99;
    structs[0].mass = 99;
    structs[0].at = [98, 97];
    resources[spectrum][0] = 99;
});

/** Arrays written back from copies of themselves: in another order, longer, and by a callback. */
const writeBack = System.create({ components: { with: [weights, bodies] } }, (row, { resources }) => {
    row[weights] = Array.from(row[weights]).sort((a, b) => a - b);
    row[bodies] = Array.from(row[bodies], body => ({ mass: body.mass * 2, at: [body.at[1], body.at[0]] }));
    resources[spectrum] = Array.from(resources[spectrum], value => value + 1).concat(7);
});

const read = System.create({ readonly: true, components: { with: [weights, bodies] } }, (row, { resources }) => {
    kept.push(row[weights], row[bodies], resources[spectrum]);
});

describe("copies of arrays in systems writing them", () => {
    beforeEach(() => { kept.length = 0; });

    it("keep what the arrays held when made, as arrays, of numbers and of plain objects", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(copyThenWrite);
        const held = kept.pop();
        const structs = [{ mass: 1, at: [2, 3] }, { mass: 4, at: [5, 6] }];
        expect(kept).toEqual([[3, 20, 1], [3, 20, 1], [3, 20, 1], [30, 201, 12], [6, 23, 4], [1, 2], structs, structs, [1, 5], [3, 20, 1]]);
        expect(kept.every(Array.isArray)).toBe(true);
        expect(typeof held === "function" ? held() : null).toEqual([3, 1, 3]);
        kept.length = 0;
        await world.run(read);
        expect(kept).toEqual([[99, 20, 1], [{ mass: 99, at: [98, 97] }, { mass: 4, at: [5, 6] }], [99, 2]]);
    });

    it("are written back whole", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(writeBack);
        await world.run(read);
        expect(kept).toEqual([[1, 3, 20], [{ mass: 2, at: [3, 2] }, { mass: 8, at: [6, 5] }], [2, 3, 7]]);
    });
});

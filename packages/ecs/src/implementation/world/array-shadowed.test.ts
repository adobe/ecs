// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { System, type F32 } from "../../index.js";
import { workers } from "../../interface/resources/workers.js";
import { createWorld } from "./create.js";

const values = Symbol();
const points = Symbol();

declare module "@adobe/ecs" {
    export interface Components {
        [values]: { type: readonly F32[] };
        [points]: { type: readonly { readonly x: F32 }[] | null };
    }
}

/** The module's own `Array`, which nothing the build writes may take for the global. */
const Array = { own: true };

const kept: unknown[] = [];
const spawn = System.create({}, ({ commands }) => { commands.spawn([values, points])({ [values]: [10, 9, 1], [points]: null }); });
const write = System.create({ components: { with: [values, points] } }, row => {
    row[values] = [...row[values], 2];
    row[points] = [{ x: 1 }];
});
const read = System.create({ readonly: true, components: { with: [values, points] } }, row => {
    kept.push(Array.own, row[values], row[values].filter(value => value > 1), row[values].slice(1), row[values].map(value => value * 2), row[points]);
});
const readShadowed = System.create({ readonly: true, components: { with: [values] } }, row => {
    const Array = null;
    kept.push(Array, row[values].filter(value => value > 9), row[values].toReversed());
});

it("arrays work in a module and a body that declare an Array of their own", async () => {
    await using world = createWorld({ [workers]: 0 });
    await world.run(spawn);
    await world.run(write);
    await world.run(read);
    await world.run(readShadowed);
    expect(kept).toEqual([true, [10, 9, 1, 2], [10, 9, 2], [9, 1, 2], [20, 18, 2, 4], [{ x: 1 }], null, [10], [2, 1, 9, 10]]);
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, type F32, type U32 } from "../../index.js";
import { definitionOf } from "../../interface/registry/index.js";
import { kernelOf } from "./attach-kernel.js";
import { createBuffer, createIssuer } from "./buffer.js";
import { createWorld } from "./create.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";
import { commandBytes, commandStride, commandTaker } from "./wasm-runtime.js";

const index = Symbol("commandingTest/index");
const health = Symbol("commandingTest/health");
const target = Symbol("commandingTest/target");
const parent = Symbol("commandingTest/parent");
const burning = Symbol("commandingTest/burning");
const heat = Symbol("commandingTest/heat");
const wet = Symbol("commandingTest/wet");
declare module "@adobe/ecs" {
    interface Components {
        [index]: { type: U32 };
        [health]: { type: F32 };
        [target]: { type: Entity };
        [parent]: { type: Entity; reference: "weak" };
        [burning]: { type: true };
        [heat]: { type: number };
        [wet]: { type: boolean };
    }
}

/** More rows than a block of commands holds, over a few archetypes. */
const rows = 3000;
const seed = System.create(({ commands }) => {
    let last = Entity.none;
    for (let i = 0; i < rows; i++) {
        const entity = commands.spawn([index, health, target])({ [index]: i, [health]: i % 10, [target]: last });
        if (i % 3 === 0) commands.add(entity, burning);
        if (i % 4 === 0) commands.add(entity, heat, i);
        if (i % 5 !== 0) commands.add(entity, parent, last);
        last = entity;
    }
});

/** Each case's system as written and as a kernel, the same body. */
const cases = {
    "a despawn of some rows": {
        written: System.create({ kernel: false, components: { with: [index, health, target] } }, (row, { commands }) => {
            row[health] -= 1;
            if (row[health] < 1) commands.despawn(row.entity);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health, target] } }, (row, { commands }) => {
            row[health] -= 1;
            if (row[health] < 1) commands.despawn(row.entity);
        }),
    },
    "several commands a row, the last winning": {
        written: System.create({ kernel: false, components: { with: [index, health, target] } }, (row, { commands }) => {
            commands.add(row.entity, heat, row[index]);
            if (row[index] % 2 === 0) commands.remove(row.entity, [heat, burning]);
            commands.add(row.entity, heat, row[index] * 2);
            if (row[index] % 7 === 0) commands.remove(row.entity, heat);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health, target] } }, (row, { commands }) => {
            commands.add(row.entity, heat, row[index]);
            if (row[index] % 2 === 0) commands.remove(row.entity, [heat, burning]);
            commands.add(row.entity, heat, row[index] * 2);
            if (row[index] % 7 === 0) commands.remove(row.entity, heat);
        }),
    },
    "commands naming other entities, in row order": {
        written: System.create({ kernel: false, components: { with: [index, health, target] } }, (row, { commands }) => {
            commands.add(row[target], heat, row[index]);
            if (row[index] % 11 === 0) commands.despawn(row[target]);
            commands.add(row.entity, heat, -1);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health, target] } }, (row, { commands }) => {
            commands.add(row[target], heat, row[index]);
            if (row[index] % 11 === 0) commands.despawn(row[target]);
            commands.add(row.entity, heat, -1);
        }),
    },
    "adds giving starts, and one number of a list": {
        written: System.create({ kernel: false, components: { with: [index, health, target] } }, (row, { commands }) => {
            if (row[index] % 2 === 0) commands.add(row.entity, burning);
            else commands.add(row.entity, [burning, heat], { [heat]: row[health] / 4 });
            if (row[index] % 5 === 0) commands.add(row.entity, burning);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health, target] } }, (row, { commands }) => {
            if (row[index] % 2 === 0) commands.add(row.entity, burning);
            else commands.add(row.entity, [burning, heat], { [heat]: row[health] / 4 });
            if (row[index] % 5 === 0) commands.add(row.entity, burning);
        }),
    },
    "commands in a loop": {
        written: System.create({ kernel: false, components: { with: [index, health, target] } }, (row, { commands }) => {
            for (let k = 0; k < 3; k++) if (row[index] % 3 === k) commands.add(row.entity, heat, k);
            if (row[health] === 4) return;
            commands.remove(row.entity, burning);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health, target] } }, (row, { commands }) => {
            for (let k = 0; k < 3; k++) if (row[index] % 3 === k) commands.add(row.entity, heat, k);
            if (row[health] === 4) return;
            commands.remove(row.entity, burning);
        }),
    },
    "a change filter": {
        written: System.create({ kernel: false, components: { with: [index, health], changed: [health] } }, (row, { commands }) => {
            if (row[health] > 6) commands.add(row.entity, heat, 100);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health], changed: [health] } }, (row, { commands }) => {
            if (row[health] > 6) commands.add(row.entity, heat, 100);
        }),
    },
    "rows after their parents": {
        written: System.create({ kernel: false, components: { with: [index, health] }, up: { through: parent } }, (row, { up, commands }) => {
            row[health] = up === null ? 1 : up[health] + 1;
            if (row[health] > 3) commands.add(row.entity, heat, row[health]);
        }),
        kernel: System.create({ kernel: true, components: { with: [index, health] }, up: { through: parent } }, (row, { up, commands }) => {
            row[health] = up === null ? 1 : up[health] + 1;
            if (row[health] > 3) commands.add(row.entity, heat, row[health]);
        }),
    },
};

let seen: string[] = [];
const read = System.create({ readonly: true, components: { with: [index, health], optional: [burning, heat, wet] } }, row => {
    seen.push(JSON.stringify([row[index], row[health], row[burning], row[heat], row[wet]]));
});

const after = async (system: System<void>, wasm: boolean) => {
    await using world = createWorld({ [workers]: 0 }, { wasm });
    await world.run(seed);
    await world.run(system);
    await world.run(system);
    seen = [];
    await world.run(read);
    return seen.sort();
};

const wasmOf = async (system: System<void>) => {
    const description = kernelOf(system);
    const definition = definitionOf(system);
    if (definition?.kind !== "system" || description === undefined) throw new Error("not a kernel");
    return bindKernel(createState(), definition, description).generateWasm();
};

/** A command giving a boolean, which WASM doesn't tell from a number. */
const soak = System.create({ kernel: true, components: { with: [index] } }, (row, { commands }) => { if (row[index] % 2 === 0) commands.add(row.entity, wet, row[index] > 5); });

const wound = System.create({ kernel: true, components: { with: [index, health] } }, row => { row[health] -= 1; });
const bury = System.create({ kernel: true, components: { with: [index, health] }, after: [wound] }, (row, { commands }) => { row[health] -= 1; if (row[health] < 1) commands.despawn(row.entity); });
const mend = System.create({ kernel: true, components: { with: [index, health] }, after: [bury] }, row => { row[health] += 5; });

describe("commands from WASM kernels", () => {
    it.each(Object.entries(cases))("%s: as the body as written, in the JS kernel and in WASM", async (_, { written, kernel }) => {
        expect(await wasmOf(kernel)).not.toBeNull();
        const expected = await after(written, false);
        expect(await after(kernel, false)).toEqual(expected);
        expect(await after(kernel, true)).toEqual(expected);
    });

    it("leave a kernel giving a command a boolean to JS", async () => {
        expect(await wasmOf(soak)).toBeNull();
        expect(await after(soak, true)).toEqual(await after(soak, false));
    });

    it("are issued by a kernel between others over the same rows", async () => {
        const frame = System.create([wound, bury, mend]);
        expect(await after(frame, true)).toEqual(await after(frame, false));
    });

    it("are taken from a block in order, a stretch of one command at a time", () => {
        const block = new Float64Array(4 * commandStride);
        const indexes = new Int32Array(block.buffer);
        ([[10, 0, 0], [11, 0, 0], [12, 2.5, 1], [13, 0, 0]] as const).forEach(([entity, value, command], k) => {
            block.set([entity, value], k * commandStride);
            indexes[(k * commandStride + 2) * 2] = command;
        });
        const buffer = createBuffer(1);
        const issue = createIssuer({ buffer }, [70, 71], [undefined, 9]);
        const stretches: (readonly [number, number])[] = [];
        // The block's rest is past what the call used.
        const whole = new Float64Array(1024 * commandStride);
        whole.set(block);
        commandTaker(whole.buffer, 0, [{ kind: 3, keys: [0], given: -1 }, { kind: 2, keys: [1, 0], given: 1 }], (command, from, first, last) => {
            stretches.push([first, last]);
            issue(command, from, first, last);
        })(4 * commandBytes);
        expect(stretches).toEqual([[0, 2], [2, 3], [3, 4]]);
        expect([...buffer.kinds.subarray(0, buffer.count)]).toEqual([3, 3, 2, 3]);
        expect([...buffer.entities.subarray(0, buffer.count)]).toEqual([10, 11, 12, 13]);
        expect([...buffer.starts.subarray(0, buffer.count)]).toEqual([0, 1, 2, 4]);
        expect([...buffer.ids.subarray(0, buffer.named)]).toEqual([70, 70, 71, 70, 70]);
        expect(buffer.values.slice(0, buffer.named)).toEqual([undefined, undefined, 9, 2.5, undefined]);
    });
});

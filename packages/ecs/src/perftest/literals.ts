// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type F32, type I32, Vec3 } from "../interface/math/index.js";
import { workers } from "../interface/resources/workers.js";
import { System } from "../interface/system/system.js";
import { createWorld } from "../implementation/index.js";
import type { Benchmark } from "./benchmark.js";
import { fastest } from "./suite.js";

// Resources whose type is one literal, which the build inlines, against the same systems reading resources that may
// change: in kernels, where a branch, a factor or a divisor is known, and in bodies as written.

const place = Symbol("literals/place");
const speed = Symbol("literals/speed");
const steps = Symbol("literals/steps");
const spot = Symbol("literals/spot");
const drift = Symbol("literals/drift");
const mode = Symbol("literals/mode");
const damping = Symbol("literals/damping");
const step = Symbol("literals/step");
const wrap = Symbol("literals/wrap");
const fixedMode = Symbol("literals/fixedMode");
const fixedDamping = Symbol("literals/fixedDamping");
const fixedStep = Symbol("literals/fixedStep");
const fixedWrap = Symbol("literals/fixedWrap");
declare module "@adobe/ecs" {
    export interface Components {
        [place]: { type: F32 };
        [speed]: { type: F32 };
        [steps]: { type: I32 };
        [spot]: { type: Vec3 };
        [drift]: { type: Vec3 };
    }
    export interface Resources {
        [mode]: { type: I32; default: 1 };
        [damping]: { type: F32; default: 0.5 };
        [step]: { type: F32; default: 0.25 };
        [wrap]: { type: I32; default: 1000 };
        [fixedMode]: { type: 1; default: 1 };
        [fixedDamping]: { type: 0.5; default: 0.5 };
        [fixedStep]: { type: 0.25; default: 0.25 };
        [fixedWrap]: { type: 1000; default: 1000 };
    }
}

const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) {
        commands.spawn([place, speed, steps])({ [place]: i % 7, [speed]: (i % 5) * 1e-6, [steps]: i });
        commands.spawn([spot, drift])({ [spot]: [i % 7, 0, 0], [drift]: [1e-6, 0, 0] });
    }
});

const systems: { readonly [name: string]: { readonly system: System<void>; readonly operation: string; readonly bytes: number } } = {
    "branch literal": {
        operation: "A kernel choosing its arithmetic by a resource of one value: a flag or mode fixed for the app.", bytes: 12,
        system: System.create({ kernel: true, components: { with: [place, speed] } }, (row, { resources }) => {
            // The type rules the other arm out; a mode widened later wouldn't.
            const chosen: number = resources[fixedMode];
            if (chosen === 1) row[place] = row[place] + row[speed]; else row[place] = row[place] * 0.5 - row[speed];
        }),
    },
    "branch resource": {
        operation: "As `branch literal`, the resource one that may change.", bytes: 12,
        system: System.create({ kernel: true, components: { with: [place, speed] } }, (row, { resources }) => {
            if (resources[mode] === 1) row[place] = row[place] + row[speed]; else row[place] = row[place] * 0.5 - row[speed];
        }),
    },
    "arithmetic literal": {
        operation: "A kernel scaling two columns by resources of one value each: a fixed step and damping.", bytes: 12,
        system: System.create({ kernel: true, components: { with: [place, speed] } }, (row, { resources }) => { row[place] = row[place] * resources[fixedDamping] + row[speed] * resources[fixedStep]; }),
    },
    "arithmetic resource": {
        operation: "As `arithmetic literal`, the resources ones that may change.", bytes: 12,
        system: System.create({ kernel: true, components: { with: [place, speed] } }, (row, { resources }) => { row[place] = row[place] * resources[damping] + row[speed] * resources[step]; }),
    },
    "move literal": {
        operation: "A kernel moving vec3s by a fixed step, a resource of one value.", bytes: 36,
        system: System.create({ kernel: true, components: { with: [spot, drift] } }, (row, { resources }) => { row[spot] = Vec3.add(row[spot], Vec3.scale(row[drift], resources[fixedStep])); }),
    },
    "move resource": {
        operation: "As `move literal`, the step one that may change.", bytes: 36,
        system: System.create({ kernel: true, components: { with: [spot, drift] } }, (row, { resources }) => { row[spot] = Vec3.add(row[spot], Vec3.scale(row[drift], resources[step])); }),
    },
    "remainder literal": {
        operation: "A kernel wrapping an integer at a resource of one value: a fixed grid or ring size.", bytes: 8,
        system: System.create({ kernel: true, components: { with: [steps] } }, (row, { resources }) => { row[steps] = (row[steps] + 7) % resources[fixedWrap]; }),
    },
    "remainder resource": {
        operation: "As `remainder literal`, the size one that may change.", bytes: 8,
        system: System.create({ kernel: true, components: { with: [steps] } }, (row, { resources }) => { row[steps] = (row[steps] + 7) % resources[wrap]; }),
    },
    "written literal": {
        operation: "`arithmetic literal` as a body run as written.", bytes: 12,
        system: System.create({ kernel: false, components: { with: [place, speed] } }, (row, { resources }) => { row[place] = row[place] * resources[fixedDamping] + row[speed] * resources[fixedStep]; }),
    },
    "written resource": {
        operation: "`arithmetic resource` as a body run as written.", bytes: 12,
        system: System.create({ kernel: false, components: { with: [place, speed] } }, (row, { resources }) => { row[place] = row[place] * resources[damping] + row[speed] * resources[step]; }),
    },
};

const count = 1_000_000;

export const literalBenchmarks: readonly Benchmark[] = Object.entries(systems).map(([name, { system, operation, bytes }]) => ({
    name: `${name} 1M`, operation, per: "rows", n: count, typical: [1_000, 1_000_000],
    best: { bytes, basis: "Each row reads the columns it uses and writes the one it changes." },
    run: async () => {
        const world = createWorld({ [workers]: 0 });
        await world.run(seed, { count });
        const best = await fastest(() => world.run(system));
        await world.dispose();
        return best;
    },
}));

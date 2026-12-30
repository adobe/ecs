// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import createWabt from 'wabt';
import { beforeAll, describe, expect, it } from 'vitest';
import { definitionOf } from '../../interface/registry/index.js';
import type { System } from '../../interface/system/system.js';
import { kernelOf } from '../world/attach-kernel.js';
import { bindKernel } from '../world/kernels.js';
import { createState, idOf } from '../world/state.js';
import type { Backend } from './describe.js';
import * as fixture from './describe.test-helper.js';
import { createMemoryCompiler, type MemoryCompiler, type SystemDescription } from './memory-compiler.js';
import { wasmHost } from './oxc.test-helper.js';

const root = fileURLToPath(new URL("../../..", import.meta.url)).replace(/\/$/, "");
const filesIn = (folder: string, extension: string): readonly string[] =>
    readdirSync(`${root}/${folder}`, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(extension)).map(file => `${root}/${folder}/${file}`);
const files = new Map([`${root}/package.json`, ...filesIn("src", ".ts"), ...filesIn("dist", ".js")].map(file => [file, readFileSync(file, "utf8")]));
const helper = `${root}/src/implementation/compiler/describe.test-helper.ts`;
const source = files.get(helper) ?? "";

let compiler: MemoryCompiler;
let systems: ReadonlyMap<string | null, SystemDescription>;
beforeAll(async () => {
    const { parse, strip } = await wasmHost();
    compiler = createMemoryCompiler({ files, packageRoot: root, parse, strip });
    const compiled = await compiler.compile(helper, source, index => JSON.stringify(`kernel:${index}`), { describe: true });
    if ("failure" in compiled) throw new Error(compiled.failure);
    systems = new Map((compiled.systems ?? []).map(system => [system.binding, system]));
}, 60000);

const described = (binding: string | null): SystemDescription => {
    const system = systems.get(binding);
    if (system === undefined) throw new Error(`no system ${binding}`);
    return system;
};
const codeOf = (backend: Backend): string => "code" in backend ? backend.code : `no code: ${backend.reason}`;
const reasonOf = (backend: Backend): string => "reason" in backend ? backend.reason : "compiled";

const features = { simd: true, threads: true, sat_float_to_int: true };
/** A module's text as wabt prints it from its bytes, which no names or grouping of locals change. */
const canonical = async (bytes: Uint8Array): Promise<string> => {
    const wabt = await createWabt();
    const module = wabt.readWasm(bytes, { ...features, readDebugNames: false });
    try {
        return module.toText({ foldExprs: false });
    } finally {
        module.destroy();
    }
};
const assembled = async (wat: string): Promise<Uint8Array<ArrayBuffer>> => {
    const wabt = await createWabt();
    const module = wabt.parseWat("described.wat", wat, features);
    try {
        // A copy in memory of its own, as WebAssembly compiles only that.
        const buffer = new Uint8Array(module.toBinary({ write_debug_names: false }).buffer);
        // Node validates shared memory, which wabt's validator doesn't take.
        if (!WebAssembly.validate(buffer)) throw new Error("the WAT assembles to a module that isn't valid");
        return buffer;
    } finally {
        module.destroy();
    }
};

/** A system's kernel bound as a world binds it, with `score`'s changes observed, as `filtered` observes them. */
const bound = (system: System<unknown>) => {
    const leaf = definitionOf(system);
    const description = kernelOf(system);
    if (leaf === undefined || leaf.kind === "composite" || description === undefined) throw new Error("not a compiled leaf");
    const state = createState(true);
    state.observed.add(idOf(state, fixture.score));
    return bindKernel(state, leaf, description);
};

describe("a module's systems described", () => {
    it("locates each system's call and names its binding", () => {
        const system = described("automatic");
        expect(source.slice(system.start, system.end)).toMatch(/^System\.create\(\{ components: \{ with: \[velocity, position\] \} \}[\s\S]*\}\)$/);
        expect(source.split("\n")[system.line - 1]?.slice(system.column - 1)).toMatch(/^System\.create\(/);
        expect([...systems.keys()]).toEqual(["automatic", "asserted", "shaded", "spawn", "observe", "named", "optional", "unflagged", "draw", "filtered", "looked", "lookupWriting", "summed", "inputs", "hypotenuse", "passed", "passedInput", "lacking", "interleaved", "commanding", "spawning", "uniform", "valued", "unguarded", null]);
    });

    it("gives an automatic kernel's JS, its WASM in f32 lanes at storage precision, and the shader it would be as a GPU kernel", () => {
        const system = described("automatic");
        expect(system).toMatchObject({ kind: "row", kernel: null, js: { kind: "compiled" }, wasm: { kind: "compiled" }, wgsl: { kind: "eligible", reason: expect.stringContaining("With `kernel: \"gpu\"`") } });
        expect(codeOf(system.js)).toContain("export const create = (booleans");
        expect(codeOf(system.js)).toContain("\n\t\trows: for (");
        expect(codeOf(system.wasm)).toContain("(func $run (type 0) (param $start i32) (param $end i32) (param $tick f64) (param $lastRun f64) (param $c0 i32)");
        expect(codeOf(system.wasm)).toContain("f32x4.mul");
        expect(codeOf(system.wgsl)).toContain("@compute @workgroup_size(64)");
        expect(system.runs).toMatch(/^WASM on the kernel pool's workers, four f32 lanes at a time; the JS kernel/);
    });

    it("gives a kernel: true kernel's WASM in f32 lanes at storage precision", () => {
        const system = described("asserted");
        expect(system).toMatchObject({ kernel: true, wasm: { kind: "compiled" }, runs: expect.stringContaining("four f32 lanes at a time") });
        expect(codeOf(system.wasm)).toContain("f32x4.add");
    });

    it("gives a GPU kernel's shader, and the kernel it runs as on the CPU without a GPU", () => {
        const system = described("shaded");
        expect(system).toMatchObject({ kernel: "gpu", js: { kind: "compiled" }, wasm: { kind: "compiled" }, wgsl: { kind: "compiled" } });
        expect(system.runs).toMatch(/^A compute shader, in a world with a GPU device; in one without, WASM on the kernel pool's workers/);
        expect(codeOf(system.wgsl)).toContain("fn kernelRow(row: u32)");
    });

    it("says why systems that run as written have no code: per-run systems, observers, render systems, kernel: false and one declared in a function", () => {
        expect(described("spawn")).toMatchObject({ kind: "per-run", runs: `Its body as written, on the "world" thread` });
        for (const backend of ["js", "wasm", "wgsl"] as const) expect(reasonOf(described("spawn")[backend])).toBe("per-run systems run as written; only row systems compile");
        expect(described("observe")).toMatchObject({ kind: "readonly", js: { kind: "none", reason: expect.stringMatching(/^a readonly system runs as written/) } });
        expect(described("draw")).toMatchObject({ kind: "render", runs: expect.stringContaining("while the world has a GPU device"), wgsl: { kind: "none", reason: expect.stringMatching(/^a render system runs as written/) } });
        const unflagged = described("unflagged");
        expect(unflagged).toMatchObject({ kernel: false, js: { kind: "none", reason: "as written, because `kernel: false`" }, wasm: { kind: "none", reason: "as written, because `kernel: false`" }, wgsl: { kind: "eligible" } });
        expect(described(null)).toMatchObject({ kind: "row", js: { kind: "none", reason: "it's declared inside a function, and kernels are declared at module scope" } });
    });

    it("says why a body reading a string runs as written, as registering its kernel finds", () => {
        const system = described("named");
        expect(reasonOf(system.js)).toBe("its body isn't a kernel: it reads label, a string, which kernels don't read yet");
        expect(reasonOf(system.wgsl)).toBe("GPU kernels need `kernel: \"gpu\"`, and this body can't be one: it reads label, a string, which kernels don't read yet");
        expect(system.runs).toBe(`Its body as written, on the "world" thread`);
    });

    it("shows the WASM of a body reading an optional component, and says why it can't be a GPU kernel", () => {
        const system = described("optional");
        expect(system).toMatchObject({ js: { kind: "compiled" }, wasm: { kind: "compiled" }, runs: expect.stringMatching(/^WASM on the kernel pool's workers/) });
        expect(reasonOf(system.wgsl)).toMatch(/^GPU kernels need `kernel: "gpu"`, and this body can't be one: a GPU kernel can't have optional components/);
    });

    it("gives WASM to a tuple resource passed to a helper whole", () => {
        expect(described("passed")).toMatchObject({ wasm: { kind: "compiled" }, wgsl: { kind: expect.stringMatching(/eligible|none/) } });
    });

    it("names what a body holds whole, and says a lookup is read untested only where one is", () => {
        expect(reasonOf(described("passedInput").wasm)).toBe("it holds `low`, a local or an argument given a value whole, whose fields the build can't tell by its type: give it the numbers it needs, or a tuple of them");
        expect(reasonOf(described("unguarded").wasm)).toBe("it reads a lookup's result, or `up`, without testing it against null first, which WASM needs");
    });

    it("says why a kernel with optional components has no WASM", () => {
        expect(reasonOf(described("lacking").wasm)).toBe("it writes an optional component where no test shows the entity has it, which fails the system, as WASM can't: test it against undefined first");
        expect(reasonOf(described("interleaved").wasm)).toBe("it has optional components and runs in an index's order, which interleaves rows with and without them, where a JS kernel is faster");
    });

    it("gives WASM to a body issuing commands it can, and says why another has none", () => {
        expect(described("commanding").wasm.kind).toBe("compiled");
        expect(reasonOf(described("uniform").wasm)).toBe("all it does is issue one command for every row, which its JS kernel issues for all of them at once");
        expect(reasonOf(described("valued").wasm)).toBe("a command gives a component a value that isn't a number, or may be missing, or gives more than one: WASM issues despawns, removes, and adds giving at most one number");
        expect(reasonOf(described("spawning").wasm)).toBe("it spawns entities, which WASM and the GPU don't");
    });

    it("gives WASM to a kernel writing through a lookup", () => {
        expect(described("lookupWriting").wasm.kind).toBe("compiled");
    });

    it("says why kernels with change filters, lookups and reductions can't be GPU kernels, from the GPU compile's own failures", () => {
        expect(reasonOf(described("filtered").wgsl)).toMatch(/a GPU kernel can't use change filters yet$/);
        expect(reasonOf(described("looked").wgsl)).toMatch(/a GPU kernel can't use lookups yet$/);
        expect(reasonOf(described("summed").wgsl)).toMatch(/a GPU kernel can't use reductions yet$/);
        expect(reasonOf(described("inputs").wgsl)).toMatch(/it reads an f64 value, such as an entity or a precision-2 number$/);
    });

    it("says why the WASM generator can't run a body its JS kernel runs", () => {
        expect(described("hypotenuse")).toMatchObject({ js: { kind: "compiled" }, runs: "The JS kernel, on the kernel pool's workers" });
        expect(reasonOf(described("hypotenuse").wasm)).toBe("it calls Math.hypot with more than two arguments, and WASM imports it taking two");
    });

    it("gives, for every kernel, the WASM and shader a world generates when it binds the kernel", async () => {
        const kernels = { automatic: fixture.automatic, asserted: fixture.asserted, shaded: fixture.shaded, optional: fixture.optional, filtered: fixture.filtered, looked: fixture.looked, lookupWriting: fixture.lookupWriting, summed: fixture.summed, inputs: fixture.inputs, hypotenuse: fixture.hypotenuse };
        for (const [binding, system] of Object.entries(kernels)) {
            const kernel = bound(system);
            const generated = await kernel.generateWasm();
            const { wasm } = described(binding);
            if (generated === null) {
                expect(wasm.kind, binding).toBe("none");
                continue;
            }
            expect(await canonical(await assembled(codeOf(wasm))), binding).toBe(await canonical(generated.bytes));
        }
        const shader = await bound(fixture.shaded).gpu();
        expect(codeOf(described("shaded").wgsl)).toBe(typeof shader === "string" ? shader : shader.code);
    });

    it("isn't given unless asked for, and costs the plugin's path nothing", async () => {
        const compiled = await compiler.compile(helper, source, index => JSON.stringify(`kernel:${index}`));
        expect(compiled).not.toHaveProperty("systems");
        const again = await compiler.compile(helper, source, index => JSON.stringify(`kernel:${index}`), { describe: true });
        if ("failure" in compiled || "failure" in again) throw new Error("a failure");
        expect(again.code).toBe(compiled.code);
        expect(again.kernels).toEqual(compiled.kernels);
    });
});

describe("systems requiring WASM", () => {
    const module = (kernel: string, body: string, keys = "") => `import { clock, Index, System, type F32 } from "../../index.js";
${keys === "" ? "" : `import { ${keys} } from "./describe.test-helper.js";`}
const width = Symbol();
declare module "@adobe/ecs" {
    export interface Components {
        [width]: { type: F32 };
    }
}
export const system = System.create({ kernel: ${kernel}, components: { with: [width${keys === "" ? "" : `, ${keys}`}] } }, ${body});
`;
    const compile = (source: string) => compiler.compile(`${root}/src/implementation/compiler/requiring.test-helper.ts`, source, index => JSON.stringify(`kernel:${index}`), { describe: true });
    const hypotenuse = "row => { row[width] = Math.hypot(row[width], 1, 2); }";

    it("fail the build at the system where the WASM generator can't run a body its JS kernel runs", async () => {
        const source = module('"wasm"', hypotenuse);
        const line = source.split("\n").findIndex(text => text.includes("System.create"));
        expect(await compile(source)).toEqual({
            failure: 'kernel: "wasm" requires WASM, and this system has none: it calls Math.hypot with more than two arguments, and WASM imports it taking two',
            location: { line: line + 1, column: "export const system = ".length + 1 },
        });
        expect(await compile(module("true", hypotenuse))).toMatchObject({ systems: [{ kernel: true, wasm: { kind: "none" } }] });
    });

    it("are described with their kernel and their WASM", async () => {
        expect(await compile(module('"wasm"', "row => { row[width] = row[width] * 2; }"))).toMatchObject({ systems: [{ kernel: "wasm", js: { kind: "compiled" }, wasm: { kind: "compiled" }, wgsl: { kind: "eligible" } }] });
    });

    it("build where a struct's field has spaces in its name, in a row and through up", async () => {
        const source = `import { Entity, System, type F32 } from "../../index.js";
const size = Symbol();
const above = Symbol();
declare module "@adobe/ecs" {
    export interface Components {
        [size]: { type: { "line height": F32; "a  b": F32 } };
        [above]: { type: Entity; reference: "weak" };
    }
}
export const rows = System.create({ kernel: "wasm", components: { with: [size] } }, row => {
    row[size] = { "line height": row[size]["line height"] * 2, "a  b": row[size]["a  b"] };
});
export const parents = System.create({ kernel: "wasm", components: { with: [size] }, up: { through: above } }, (row, { up }) => {
    if (up !== null) row[size] = { "line height": up[size]["line height"], "a  b": up[size]["a  b"] };
});
`;
        expect(await compile(source)).toMatchObject({ systems: [{ binding: "rows", wasm: { kind: "compiled" } }, { binding: "parents", wasm: { kind: "compiled" } }] });
    });

    it("fail the build by the types of another module's keys, and of the package's own", async () => {
        const failure = expect.stringContaining("requires WASM, and this system has none: it calls Math.hypot");
        expect(await compile(module('"wasm"', "row => { row[width] = Math.hypot(row[score], 1, 2); }", "score"))).toMatchObject({ failure });
        expect(await compile(module('"wasm"', "(row, { resources }) => { row[width] = Math.hypot(resources[clock].delta, 1, 2); }"))).toMatchObject({ failure });
        expect(await compile(module('"wasm"', "(row, { resources }) => { row[width] = row[score] * resources[clock].delta; }", "score"))).toMatchObject({ systems: [{ kernel: "wasm", wasm: { kind: "compiled" } }] });
    });

    it("build where only registering them tells, as with a lookup through an index", async () => {
        const source = module('"wasm", lookup: { same: { index: byWidth } }', "(row, { lookup }) => { row[width] = Math.hypot(lookup.same(row[width]).length, 1, 2); }")
            .replace("export const system", "const byWidth = Index.create({ key: [width] });\nexport const system");
        expect(await compile(source)).toMatchObject({ systems: [{ kernel: "wasm", wasm: { kind: "registration" } }] });
    });
});

describe("the keys of another module", () => {
    const keys = `${root}/src/implementation/compiler/apart.test-helper.ts`;
    const declared = `import type { F32 } from "../../index.js";
export const width = Symbol();
export const box = Symbol();
export const canvas = Symbol();
export const samples = Symbol();
declare module "@adobe/ecs" {
    export interface Components { [width]: { type: F32 }; [box]: { type: Box } }
    export interface Resources { [canvas]: { type: HTMLCanvasElement | null; thread: "main" }; [samples]: { type: Float32Array; length: 16 } }
}
interface Box { readonly low: F32; readonly high: F32 }
`;
    const describeOne = async (body: string): Promise<SystemDescription> => {
        const apart = createMemoryCompiler({ files: new Map([...files, [keys, declared]]), packageRoot: root, ...await wasmHost() });
        const compiled = await apart.compile(`${root}/src/implementation/compiler/reading.test-helper.ts`, `import { System } from "../../index.js";
import * as Keys from "./apart.test-helper.js";
export const system = System.create({ components: { with: [Keys.width, Keys.box] } }, ${body});
`, index => JSON.stringify(`kernel:${index}`), { describe: true });
        const [system] = "failure" in compiled ? [] : compiled.systems ?? [];
        if (system === undefined) throw new Error("failure" in compiled ? compiled.failure : "no system");
        return system;
    };

    it("are laid out by their types there: a struct's, and a typed array's of its length", async () => {
        expect((await describeOne("row => { row[Keys.width] = row[Keys.box].high - row[Keys.box].low; }")).wasm).toMatchObject({ kind: "compiled" });
        expect((await describeOne("(row, { resources }) => { row[Keys.width] = resources[Keys.samples][Math.floor(row[Keys.width])]; }")).wasm).toMatchObject({ kind: "compiled" });
    });

    it("are objects where their types aren't data, which WASM can't read", async () => {
        expect((await describeOne("(row, { resources }) => { row[Keys.width] = resources[Keys.canvas].width; }")).wasm).toMatchObject({ kind: "none" });
    });
});

describe("keys named through a namespace", () => {
    /** The helper's systems again, in a module of their own, naming each key by `space`: `""` for its binding, `"Keys."` for its namespace member. */
    const module = (space: string): string => `import { System, Vec2, Vec3 } from "../../index.js";
${space === "" ? `import { aim, delta, drift, flag, position, score, spot, target, total, velocity } from "./describe.test-helper.js";` : `import * as Keys from "./describe.test-helper.js";`}
export const moved = System.create({ components: { with: [${space}velocity, ${space}position] } }, (row, { resources }) => {
    row[${space}position] = Vec3.add(row[${space}position], Vec3.scale(row[${space}velocity], resources[${space}delta]));
});
export const shaded = System.create({ kernel: "gpu", components: { with: [${space}drift, ${space}spot] } }, row => {
    row[${space}spot] = Vec2.add(row[${space}spot], row[${space}drift]);
});
export const filtered = System.create({ components: { with: [${space}score], changed: [${space}score], where: { [${space}score]: { ">": 0 } } } }, row => {
    row[${space}score] = Math.max(row[${space}score], 0) % 7;
});
export const looked = System.create({ components: { with: [${space}target, ${space}aim] }, lookup: { other: { with: [${space}score, ${space}flag], changed: [${space}score] } } }, (row, { lookup }) => {
    const found = lookup.other(row[${space}target]);
    row[${space}aim] = found === null ? 0 : found[${space}flag] ? found[${space}score] : -found[${space}score];
});
export const summed = System.create({ components: { with: [${space}score] } }, (row, { reduce }) => {
    reduce[${space}total](row[${space}score]);
});
`;
    const describe = async (space: string): Promise<ReadonlyMap<string | null, SystemDescription>> => {
        const file = `${root}/src/implementation/compiler/namespaced.ts`;
        const compiled = await compiler.compile(file, module(space), index => JSON.stringify(`kernel:${index}`), { describe: true });
        if ("failure" in compiled) throw new Error(compiled.failure);
        return new Map((compiled.systems ?? []).map(system => [system.binding, system]));
    };
    /** A system's compiled forms, each key named as its binding would name it, so a reason naming `Keys.velocity` reads `velocity`. */
    const compiledForms = (system: SystemDescription | undefined) => system === undefined ? undefined
        : JSON.parse(JSON.stringify({ kind: system.kind, kernel: system.kernel, runs: system.runs, js: system.js, wasm: system.wasm, wgsl: system.wgsl }).replaceAll("Keys.", ""));

    it("compiles each system to the same JS, WASM and WGSL as its keys' bindings do", async () => {
        const plain = await describe("");
        const namespaced = await describe("Keys.");
        expect([...namespaced.keys()]).toEqual([...plain.keys()]);
        for (const binding of plain.keys()) expect([binding, compiledForms(namespaced.get(binding))]).toEqual([binding, compiledForms(plain.get(binding))]);
        expect(namespaced.get("moved")).toMatchObject({ js: { kind: "compiled" } });
    }, 60000);
});

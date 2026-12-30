// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import type { Schema } from '../../interface/schema/schema.js';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseAst } from 'vite';
import { transformKernels } from '../compiler/transform.js';
import { createLinker } from '../compiler/link.js';
import { nodeCopies, ownCopy } from '../compiler/paths.js';
import { estreeOf } from '../compiler/estree.js';
import { printWat } from '../compiler/wat.js';
import type { Program } from './kernel.js';
import { generateWasmOrReason, type ArrayItems, type WasmArray, type WasmColumn } from './wasm.js';
import { generateWgsl } from './wgsl.js';

const numbers: Schema = { type: "array", items: { type: "number", precision: 1 } };
const structs: Schema = { type: "array", items: { type: "object", properties: { position: { type: "array", items: { type: "number", precision: 1 }, minItems: 3, maxItems: 3 }, mass: { type: "number", precision: 1 }, resting: { type: "boolean" } }, required: ["position", "mass", "resting"] } };
const route: Schema = { type: "array", items: { type: "array", items: { type: "number", precision: 1 }, minItems: 3, maxItems: 3 } };

const parse = (code: string) => estreeOf(parseAst(code));

const header = `import { System, Vec3 } from "ecs";
const samples = "samples";
const bodies = "bodies";
const route = "route";
const weights = "weights";
const order = "order";
`;

/** `bodies`' structs, `{ position: Vec3; mass: F32; resting: boolean }`, as the world lays them out: 20 bytes each. */
const bodyItems = {
    stride: 20,
    leaves: [
        { path: ["position", 0], view: "f32", offset: 0, boolean: false }, { path: ["position", 1], view: "f32", offset: 4, boolean: false },
        { path: ["position", 2], view: "f32", offset: 8, boolean: false }, { path: ["mass"], view: "f32", offset: 12, boolean: false },
        { path: ["resting"], view: "u8", offset: 16, boolean: true },
    ],
} as const;

/** `route`'s Vec3s, 12 bytes each. */
const routeItems: ArrayItems = { stride: 12, leaves: [0, 1, 2].map(k => ({ path: [k], view: "f32", offset: 4 * k, boolean: false })) };

/** A kernel of `body` over `samples`, an array of f32s, and `order`, a number: its JS and its program. */
const compile = async (body: string, components = "samples, order"): Promise<{ readonly js: string; readonly program: Program; readonly columns: readonly WasmColumn[] }> => {
    const source = `${header}export const k = System.create({ kernel: true, components: { with: [${components}] } }, (row, { resources }) => {\n${body}\n});\n`;
    const result = await transformKernels(source, "/test.js", parse, async specifier => specifier === "ecs" ? ownCopy : null,
        index => JSON.stringify(`kernel:${index}`), createLinker({
            packages: nodeCopies,
            schemas: file => ({ schemas: new Map<string, Schema>(file === "/test.js" ? [["samples", numbers], ["bodies", structs], ["route", route], ["weights", numbers], ["order", { type: "number" }]] : []), files: [] }),
            // The package's own modules, which `Vec3` comes from, are read from their files.
            resolve: async (specifier, importer) => {
                if (specifier === "ecs") return ownCopy.index;
                if (!specifier.startsWith(".")) return { error: `${specifier} can't be resolved` };
                const path = resolve(dirname(importer), specifier);
                return existsSync(path.replace(/\.js$/, ".ts")) ? path.replace(/\.js$/, ".ts") : path;
            },
            load: async file => {
                const code = await readFile(file, "utf8");
                if (!file.endsWith(".ts")) return { code };
                const { transformWithOxc } = await import("vite");
                return { code: (await transformWithOxc(code, file, { lang: "ts" })).code };
            },
        }, parse));
    if (result === null || "failure" in result) throw new Error(result === null ? "no kernel" : result.failure.message);
    const found = / program: (.*?), reducedShapes: /.exec(result.code);
    if (found === null) throw new Error("no program");
    // The description prints its program as JSON.
    const program = JSON.parse(found[1] ?? "null") as Program;
    // Its columns as the world gives them: `samples`' handles, `order`'s f64s, and tick columns.
    const kinds = [.../ columns: \[(.*?)\], shapes: /.exec(result.code)?.[1]?.matchAll(/kind: "(\w+)"/g) ?? []].map(match => match[1]);
    const arrays = [.../ columns: \[(.*?)\], shapes: /.exec(result.code)?.[1]?.matchAll(/kind: "array", component: (\w+)/g) ?? []].map(match => match[1]);
    let array = 0;
    const columns = kinds.map((kind): WasmColumn => kind === "array" ? (arrays[array++] === "bodies"
        ? { view: "u32", stride: 4, offset: 0, boolean: false, component: 0, items: bodyItems }
        : { view: "u32", stride: 4, offset: 0, boolean: false, component: 0, element: "f32" })
        : kind === "field" ? { view: "f64", stride: 8, offset: 0, boolean: false, component: 1 }
        : { view: "u32", stride: 4, offset: 0, boolean: false, component: -1 });
    return { js: result.kernels[0] ?? "", program, columns };
};

const wat = ({ program, columns }: { readonly program: Program; readonly columns: readonly WasmColumn[] }): string => {
    // Resource 0, where a kernel reads one, is `route`, an array of Vec3s.
    const generated = generateWasmOrReason(program, columns, () => "number", true, 0, [], [], [], [], [], false, () => ({ name: "Uint8Array", length: 0, items: routeItems }), true);
    if (typeof generated === "string") throw new Error(generated);
    const printed = printWat(generated.bytes);
    if ("failure" in printed) throw new Error(printed.failure);
    return printed.wat;
};

/** How many times `pattern` matches in `text`. */
const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

describe("arrays of numbers in kernels", () => {
    it("read and write a counted loop's elements in place, with no check, and stamp the row changed once", async () => {
        const compiled = await compile(`const values = row[samples];
for (let i = 0; i < values.length; i++) values[i] = values[i] * 2;
for (const value of values) row[order] = row[order] + value;`);
        const { js } = compiled;
        // JS: each row's typed array, indexed directly, its row stamped once whatever it writes.
        expect(js).toMatch(/a0\[i\]\[i_\d+\] = \(a0\[i\]\[i_\d+\] \* 2\);/);
        expect(js).not.toContain("?? NaN");
        expect(count(js, /c\d+\[x\d+\] = tick;/g)).toBe(2);
        // WASM: loads and stores of f32s at the record's elements, with no select of NaN nor a test before a store.
        const text = wat(compiled);
        expect(count(text, /f32\.load/g)).toBe(2);
        expect(count(text, /f32\.store/g)).toBe(1);
        expect(text).not.toContain("select");
        expect(text).not.toContain("nan");
    });

    it("check an index they can't prove, reading undefined and dropping a write past the end", async () => {
        const compiled = await compile(`const values = row[samples];
const at = row[order];
values[at] = 1;
row[order] = values[at + 1];`);
        expect(compiled.js).toMatch(/ = a0\[i\]\[\(?[a-z_0-9]+ \+ 1\)?\];/);
        const text = wat(compiled);
        // A read selects NaN past the end; a write is behind a test.
        expect(text).toContain("select");
        expect(text).toContain("f64.const nan");
    });

    it("prove an index by a guard, a stride, or one check before a loop of a constant bound", async () => {
        const guarded = await compile(`const values = row[samples];
let total = 0;
for (let i = 0; i < row[order]; i++) if (i < values.length) total += values[i];
row[order] = total;`);
        expect(wat(guarded)).not.toContain("nan");
        const strided = await compile(`const values = row[samples];
let total = 0;
for (let i = 0; i + 1 < values.length; i += 2) total += values[i] * values[i + 1];
row[order] = total;`);
        expect(wat(strided)).not.toContain("nan");
        const hoisted = await compile(`const values = row[samples];
const n = 4;
let total = 0;
for (let i = 0; i < n; i++) total += values[i];
row[order] = total;`);
        // One check of the bound against the length picks the loop that reads without a check; the other checks each.
        expect(hoisted.js).toContain("(4 <= a0[i].length)");
        expect(count(hoisted.js, /a0\[i\]\[i_\d+\]/g)).toBe(2);
    });

    it("run in WASM as in JS: elements scaled, NaN read and writes dropped past the end", async () => {
        const { program, columns } = await compile(`const values = row[samples];
for (let i = 0; i < values.length; i++) values[i] = values[i] * 3 + 1;
const at = row[order];
values[at] = 9;
row[order] = values[at + 1];`);
        const generated = generateWasmOrReason(program, columns, () => "number", true, 0, [], [], [], [], [], false, () => null, false);
        if (typeof generated === "string") throw new Error(generated);
        const memory = new WebAssembly.Memory({ initial: 1, maximum: 16, shared: true });
        const words = new Uint32Array(memory.buffer);
        // Two rows' handles at 0, orders at 64, ticks at 128 on; records at 1024 (handle 128) and 1088 (handle 136).
        const handles = [128, 136];
        const lengths = [3, 2];
        handles.forEach((handle, row) => {
            words[handle * 2] = lengths[row] * 4;
            words[row] = handle;
            new Float32Array(memory.buffer, handle * 8 + 8, lengths[row]).set(lengths[row] === 3 ? [1, 2, 3] : [4, 5]);
        });
        const orders = new Float64Array(memory.buffer, 64, 2);
        orders.set([1, 2]);
        const run = new WebAssembly.Instance(new WebAssembly.Module(generated.bytes), { env: { memory } }).exports.run;
        if (typeof run !== "function") throw new Error("no run export");
        const addresses = columns.map((_, column) => column === 0 ? 0 : column === 1 ? 64 : 128 + column * 64);
        run(0, 2, 7, -1, ...addresses);
        // Row 0: [4, 7, 10], then 9 at 1, then reads 10 at 2. Row 1: [13, 16], 9 at 2 dropped, NaN read at 3.
        expect([...new Float32Array(memory.buffer, 128 * 8 + 8, 3)]).toEqual([4, 9, 10]);
        expect([...new Float32Array(memory.buffer, 136 * 8 + 8, 3)]).toEqual([13, 16, 0]);
        expect(orders[0]).toBe(10);
        expect(orders[1]).toBeNaN();
    });

    it("store one member of a struct at an index alone, at its offset, with no check where proven, and stamp the row once", async () => {
        const compiled = await compile(`const values = row[bodies];
for (let i = 0; i < values.length; i++) { values[i].mass = values[i].position[2] * 2; values[i].resting = true; }
values[row[order]].mass = 1;`, "bodies, order");
        // JS: the leaf's view of each row's array, at `i` times its stride plus its offset; the unproven index through its leaf, which checks it.
        expect(compiled.js).toMatch(/a\d+\[i\]\.views\[lw\d+\]\[i_\d+ \* ls\d+ \+ lo\d+\] = \(a\d+\[i\]\.views\[lw\d+\]\[i_\d+ \* ls\d+ \+ lo\d+\] \* 2\);/);
        expect(compiled.js).toMatch(/al\d+\.write\(a\d+\[i\], c\d+\[x\d+\], 1\);/);
        expect(count(compiled.js, /c\d+\[x\d+\] = tick;/g)).toBe(1);
        const text = wat(compiled);
        // A store of the mass, of `resting` and of the mass at the row's order; a load of the position's z.
        expect(count(text, /f32\.store/g)).toBe(2);
        expect(count(text, /i32\.store8/g)).toBe(1);
        expect(count(text, /f32\.load/g)).toBe(1);
        expect(text).toMatch(/f32\.store offset=12/);
        expect(text).toMatch(/f32\.load offset=8/);
        // Only the store at the row's order is checked: it's behind a test, and nothing reads NaN.
        expect(count(text, /\bif\b/g)).toBe(count(wat(await compile(`const values = row[bodies];
for (let i = 0; i < values.length; i++) { values[i].mass = values[i].position[2] * 2; values[i].resting = true; }`, "bodies, order")), /\bif\b/g) + 1);
    });

    it("replace an array whole by a map reading only its own element as a loop storing each leaf in place, allocating nothing", async () => {
        const compiled = await compile(`row[bodies] = row[bodies].map(p => ({ position: Vec3.scale(p.position, 2), mass: p.mass + 1, resting: !p.resting }));
row[samples] = row[samples].map(x => x * 2);`, "bodies, samples");
        expect(compiled.js).not.toContain(".map(");
        expect(compiled.js).not.toMatch(/= \[|\{ position/);
        // Each leaf of each element stored at its offset, and each number in place.
        expect(count(compiled.js, /a\d+\[i\]\.views\[lw\d+\]\[k_\d+ \* ls\d+ \+ lo\d+\] = /g)).toBe(5);
        expect(compiled.js).toMatch(/let x_\d+ = a\d+\[i\]\[k_\d+\];/);
        expect(compiled.js).toMatch(/a\d+\[i\]\[k_\d+\] = \(x_\d+ \* 2\);/);
        const text = wat(compiled);
        expect(count(text, /f32\.store/g)).toBe(5);
        expect(count(text, /i32\.store8/g)).toBe(1);
        expect(text).not.toMatch(/\bcall\b/);
    });

    it("run a map reading other elements as written", async () => {
        await expect(compile("row[bodies] = row[bodies].map((p, i) => ({ position: p.position, mass: row[bodies][0].mass, resting: p.resting }));", "bodies"))
            .rejects.toThrow("reads other elements of the array it replaces");
    });

    it("load a struct used whole into a local per leaf, and store a tuple, Vec3's arithmetic included, leaf by leaf", async () => {
        const compiled = await compile(`const values = row[bodies];
for (let i = 0; i < values.length; i++) {
    values[i].position = Vec3.add(values[i].position, [1, 2, 3]);
    const held = values[i];
    values[i].mass = held.position[0];
    values[i].position = [held.mass, 0, 0];
}`, "bodies");
        expect(compiled.js).not.toMatch(/\[1, 2, 3\]|\[held|Vec3/);
        const text = wat(compiled);
        // Three stores of the sum, the mass, then three of the tuple; no allocation.
        expect(count(text, /f32\.store/g)).toBe(7);
        expect(text).not.toMatch(/\bcall\b/);
        // The element held whole is read before the stores after it: its leaves are locals, loaded once.
        expect(compiled.js).toMatch(/const held_\d+ = a0\[i\]\.views/);
    });

    it("read and write a resource's array of structs leaf by leaf at its offsets, marking it changed once a run", async () => {
        const compiled = await compile(`const path = resources[route];
row[order] = path[1][2] + path.length;
path[0][1] = 5;`, "order");
        expect(compiled.js).toMatch(/r0\.views\[lw\d+\]\[1 \* ls\d+ \+ lo\d+\]|al\d+\.read\(r0, 1\)/);
        expect(compiled.js).toMatch(/al\d+\.write\(r0, 0, 5\)|r0\.views\[lw\d+\]\[0 \* ls\d+ \+ lo\d+\] = 5/);
        const text = wat(compiled);
        expect(text).toMatch(/f32\.load offset=8/);
        expect(text).toMatch(/f32\.store offset=4/);
    });
});

/** `route`, resource 0 of the WGSL kernels, unless one gives another. */
const routeResource: WasmArray = { name: "Uint8Array", length: 0, items: routeItems };

/** A kernel's WGSL, its number columns held as f32s, as a GPU layout holds them; resource 0 is `resource`. */
const wgsl = ({ program, columns }: { readonly program: Program; readonly columns: readonly WasmColumn[] }, resource = routeResource): string => {
    const generated = generateWgsl(program, columns.map(column => column.view === "f64" ? { ...column, view: "f32", stride: 4 } : column), () => "number", [],
        scalar => scalar.source === "resource" ? "u32" : "f32", () => resource);
    if (typeof generated === "string") throw new Error(generated);
    return generated.code;
};

describe("arrays in WGSL kernels", () => {
    it("read and write a counted loop's numbers in place, at the record's word plus the index, with no check", async () => {
        const code = wgsl(await compile(`const values = row[samples];
for (let i = 0; i < values.length; i++) values[i] = values[i] * 2;`, "samples"));
        // The row's record, its length its first word, its elements after it.
        expect(code).toMatch(/let a0 = memory\[parameters\[1u?\] \+ row/);
        expect(code).toMatch(/i32\(memory\[a0\]\)/);
        expect(code).toMatch(/memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\)\] = bitcast<u32>\(\(bitcast<f32>\(memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\)\]\) \* 2\.0f\)\);/);
        expect(code).not.toContain("select(bitcast<f32>(nanBits)");
        expect(code).not.toMatch(/if \(\(?bitcast<u32>/);
        expect(code).toContain("loop {");
    });

    it("store one member of a struct at its offset in its element, checking only the index it can't prove", async () => {
        const code = wgsl(await compile(`const values = row[bodies];
for (let i = 0; i < values.length; i++) values[i].mass = values[i].position[2] * 2;
values[row[order]].mass = 1;`, "bodies, order"));
        // Mass at byte 12 of each 20-byte element: word 3 of 5.
        expect(code).toMatch(/memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\) \* 5u \+ 3u\] = bitcast<u32>\(\(bitcast<f32>\(memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\) \* 5u \+ 2u\]\) \* 2\.0f\)\);/);
        // The row's order isn't proven one of its indexes: the store is behind a test, and dropped where it isn't.
        expect(code).toMatch(/if \([^\n]*< f32\(memory\[a0\]\)[^\n]*\) \{ memory\[a0 \+ 1u \+ [^\n]* \* 5u \+ 3u\] = bitcast<u32>\(1\.0f\); \}/);
    });

    it("store a boolean member in its byte, a struct whole leaf by leaf, and map an array in place", async () => {
        const code = wgsl(await compile(`row[bodies] = row[bodies].map(p => ({ position: Vec3.scale(p.position, 2), mass: p.mass, resting: !p.resting }));`, "bodies"));
        expect(code).not.toContain("map");
        // Resting at byte 16, the low byte of word 4: the other bytes kept.
        expect(code).toMatch(/memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\) \* 5u \+ 4u\] = \(memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\) \* 5u \+ 4u\] & 0xFFFFFF00u\) \| select\(0u, 1u, /);
        expect(code.match(/memory\[a0 \+ 1u \+ bitcast<u32>\(\w+_\d+\) \* 5u(?: \+ [0-3]u)?\] = bitcast<u32>/g)?.length).toBe(4);
    });

    it("read and write a resource's array of structs through its record's address", async () => {
        const code = wgsl(await compile(`const path = resources[route];
row[order] = path[1][2] + path.length;
path[0][1] = 5;`, "order"));
        expect(code).toMatch(/let r0 = memory\[parameters\[\d+u?\]\];/);
        expect(code).toMatch(/if \([^\n]*\) \{ memory\[r0 \+ 1u \+ [^\]\n]* \* 3u \+ 1u\] = bitcast<u32>\(5\.0f\); \}/);
    });

    it("read and write a resource's array of bytes in their words through its record's address, checking only the index it can't prove", async () => {
        const code = wgsl(await compile(`const values = resources[weights];
let total = 0;
for (let i = 0; i < values.length; i++) total += values[i];
row[order] = total;
values[1] = 7;`, "order"), { name: "Uint8Array", length: 0 });
        expect(code).toMatch(/let r0 = memory\[parameters\[\d+u?\]\];/);
        expect(code).toContain("loop {");
        // The counted loop's byte read from its word, unchecked.
        expect(code).not.toContain("select(bitcast<f32>(nanBits)");
        expect(code).toMatch(/l_\d+ = \(l_\d+ \+ f32\(\(\(memory\[r0 \+ 1u \+ \(\(bitcast<u32>\(l_\d+\) \* 1u \+ 0u\) >> 2u\)\] >> \(\(\(bitcast<u32>\(l_\d+\) \* 1u \+ 0u\) & 3u\) \* 8u\)\) & 0xFFu\)\)\);/);
        // Element 1 isn't proven: its store is behind a test against the length, keeping its word's other bytes.
        expect(code).toMatch(/if \(\([^\n]*< f32\(memory\[r0\]\)[^\n]*\)\) \{ memory\[r0 \+ 1u \+ [^\n]*\] = \(memory\[r0 \+ 1u \+ [^\n]*\] & ~\(0xFFu << [^\n]*\)\) \| \(\(7u & 0xFFu\) << /);
    });
});

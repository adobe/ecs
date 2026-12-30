// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import type { Schema } from '../../interface/schema/schema.js';
import { describe, expect, test } from 'vitest';
import { parseAst } from 'vite';
import { transformKernels } from './transform.js';
import { createLinker } from './link.js';
import { nodeCopies, ownCopy } from './paths.js';
import { estreeOf } from './estree.js';

const numbers: Schema = { type: "array", items: { type: "number", precision: 1 } };
const structs: Schema = { type: "array", items: { type: "object", properties: { position: { type: "array", items: { type: "number", precision: 1 }, minItems: 3, maxItems: 3 }, mass: { type: "number", precision: 1 }, resting: { type: "boolean" } }, required: ["position", "mass", "resting"] } };

const parse = (code: string) => estreeOf(parseAst(code));

const header = `import { System, Vec3 } from "ecs";
const weights = "weights";
const order = "order";
const spectrum = "spectrum";
const bodies = "bodies";
const kept = [];
`;

/** Transforms a module of `source`, whose keys `weights` and `spectrum` are arrays of numbers: its code, or its failure. */
const transform = async (source: string): Promise<string> => {
    const result = await transformKernels(`${header}${source}`, "/test.js", parse, async specifier => specifier === "ecs" ? ownCopy : null,
        index => JSON.stringify(`kernel:${index}`), createLinker({
            packages: nodeCopies,
            schemas: file => ({ schemas: new Map<string, Schema>(file === "/test.js" ? [["weights", numbers], ["spectrum", numbers], ["bodies", structs]] : []), files: [] }),
            resolve: async specifier => specifier === "ecs" ? ownCopy.index : { error: `${specifier} can't be resolved` },
            load: async () => ({ code: "" }),
        }, parse));
    if (result === null) return "";
    return "failure" in result ? `failure: ${result.failure.message}` : result.code;
};

const system = (body: string, declaration = "components: { with: [weights, order] }"): string => `export const s = System.create({ kernel: false, ${declaration} }, ${body});\n`;

describe("arrays of numbers in bodies", () => {
    test("fail the build for a call changing their length, one a typed array lacks, or assigning their length", async () => {
        expect(await transform(system("(row) => { row[weights].push(1); }"))).toContain("failure: an array of numbers keeps its length in a system, so it has no push");
        expect(await transform(system("(row) => { const w = row[weights]; w.splice(0, 1); }"))).toContain("so it has no splice");
        expect(await transform(system("(row) => { row[weights].length = 0; }"))).toContain("failure: an array of numbers keeps its length in a system");
        expect(await transform(system("(row) => { kept.push(row[weights].concat([1])); }"))).toContain("has no concat");
        expect(await transform(system("({ resources }) => { resources[spectrum].pop(); }", "resources: { read: [spectrum] }"))).toContain("so it has no pop");
    });

    test("count writing an element, directly, through a const, or in a function they're passed to, as writing them", async () => {
        expect(await transform(system("(row) => { row[weights][0] = 1; }"))).toContain("mutate: [weights]");
        expect(await transform(system("(row) => { const w = row[weights]; for (let i = 0; i < w.length; i++) w[i] *= 2; }"))).toContain("mutate: [weights]");
        expect(await transform(`const scale = (values, by) => { for (let i = 0; i < values.length; i++) values[i] *= by; };\n${system("(row) => { scale(row[weights], 2); }")}`)).toContain("mutate: [weights]");
        expect(await transform(system("(row) => { row[weights].fill(0); }"))).toContain("mutate: [weights]");
        expect(await transform(system("(row) => { kept.push(row[weights][0]); }"))).not.toContain("mutate");
    });

    test("copy one a reading system lets escape into an array, and keep every use inside its run in place", async () => {
        const escaped = await transform(system("(row) => { kept.push(row[weights]); }", "readonly: true, components: { with: [weights] }"));
        expect(escaped).toContain("kept.push(copyArray$(row[weights]))");
        expect(escaped).toContain("function copyArray$(value) { return ArrayBuffer.isView(value) ? Array.from(value) : typeof value?.toArray === \"function\" ? value.toArray() : value; }");
        const returned = await transform(system("({ resources }) => resources[spectrum]", "readonly: true, resources: { read: [spectrum] }"));
        expect(returned).toContain("=> copyArray$(resources[spectrum])");
        const aliased = await transform(system("(row) => { const w = row[weights]; let total = 0; for (const x of w) total += x; kept.push(w, w.length, w[0]); }", "readonly: true, components: { with: [weights] }"));
        expect(aliased).toContain("kept.push(copyArray$(w), w.length, w[0])");
        expect(aliased).toContain("for (const x of w)");
        const captured = await transform(system("(row) => { const w = row[weights]; kept.push(() => w[0]); }", "readonly: true, components: { with: [weights] }"));
        // A function may run after the system, so what it holds is copied where it's declared.
        expect(captured).toContain("const w = copyArray$(row[weights]); kept.push(() => w[0]);");
    });

    test("keep one passed to a module function that keeps it inside the run in place, and copy one passed to any other", async () => {
        const followed = await transform(`function total(values) { let sum = 0; for (let i = 0; i < values.length; i++) sum += values[i]; return sum; }\n${system("(row) => { kept.push(total(row[weights])); }", "readonly: true, components: { with: [weights] }")}`);
        expect(followed).toContain("kept.push(total(row[weights]))");
        const keeping = await transform(`function keep(values) { kept.push(values); }\n${system("(row) => { keep(row[weights]); }", "readonly: true, components: { with: [weights] }")}`);
        expect(keeping).toContain("keep(copyArray$(row[weights]))");
        expect(await transform(system("(row) => { console.log(row[weights]); }", "readonly: true, components: { with: [weights] }"))).toContain("console.log(copyArray$(row[weights]))");
    });

    test("fail the build for one a writing system lets escape", async () => {
        expect(await transform(system("(row) => { row[weights][0] = 1; kept.push(row[weights]); }")))
            .toContain("failure: this system writes weights, an array of numbers its body holds as its storage, valid only while it runs, and it's passed to a function the build can't follow");
        expect(await transform(system("(row) => { const w = row[weights]; w[0] = 1; return w; }"))).toContain("failure: this system writes weights");
    });

    const every = "components: { with: [weights, bodies, order] }, resources: { write: [spectrum] }";
    /** A system writing its arrays, then running `body`. */
    const writing = (body: string): string => system(`(row, { resources }) => { row[weights][0] = 1; row[bodies][0].mass = 1; resources[spectrum][0] = 1; ${body} }`, every);

    test.each([
        ["of an array", "kept.push(Array.from(row[weights]));"],
        ["of one through a const", "const w = row[weights]; kept.push(Array.from(w));"],
        ["of a resource's", "kept.push(Array.from(resources[spectrum]));"],
        ["with a callback", "kept.push(Array.from(row[weights], (x, i) => x * i));"],
        ["with a callback reading the array", "const w = row[weights]; kept.push(Array.from(w, x => x + w[0]));"],
        ["with a callback by name", "kept.push(Array.from(row[weights], String));"],
        ["of an array of structs", "const b = row[bodies]; kept.push(Array.from(b), Array.from(row[bodies], x => x.mass));"],
        ["written back", "row[weights] = Array.from(row[weights], x => x * 2); row[bodies] = Array.from(row[bodies]);"],
    ])("take Array.from %s as reading its elements, a copy in itself", async (_, body) => {
        const code = await transform(writing(body));
        expect(code).toContain("mutate: [weights, bodies]");
        expect(bodyOf(code)).toContain(body);
        expect(await transform(system(`(row, { resources }) => { ${body.includes("] =") ? "" : body} }`, `readonly: true, ${every.replace("write:", "read:")}`))).not.toMatch(/failure|copyArray\$\((row|resources|w|b)/);
    });

    test("take Array.from as any function where Array isn't the global", async () => {
        const copying = "kept.push(Array.from(row[weights]));";
        const failure = "it's passed to a function the build can't follow";
        for (const [before, body] of [
            ["", `const Array = { from: x => x }; ${copying}`], ["", `{ let Array = null; } ${copying}`], ["const Array = { from: x => x };\n", copying],
            ["import Array from \"other\";\n", copying], ["class Array {}\n", copying],
        ] as const) expect(await transform(`${before}${writing(body)}`)).toContain(failure);
        expect(await transform(system(`(row, context, Array) => { row[weights][0] = 1; ${copying} }`))).toContain(failure);
        expect(await transform(`const make = Array => System.create({ kernel: false, components: { with: [weights] } }, row => { row[weights][0] = 1; ${copying} });\n`)).toContain(failure);
        // In a module's function, what that function binds counts.
        expect(await transform(`function keep(values, Array) { kept.push(Array.from(values)); }\n${writing("keep(row[weights], null);")}`)).toContain(failure);
        expect(await transform(`function keep(values) { kept.push(Array.from(values)); }\n${writing("keep(row[weights]);")}`)).not.toContain("failure");
        // Its other arguments, and its other methods, may keep an array.
        expect(await transform(writing("kept.push(Array.from([1], () => 1, row[weights]));"))).toContain(failure);
        expect(await transform(writing("kept.push(Array.of(row[weights]));"))).toContain(failure);
    });

    test("copy one an async or generator callback holds, which runs on after the call it's passed to returns", async () => {
        const calls = ["Array.from(w, async x => x + w[0])", "w.map(async x => x + w[0])", "Array.from(w, function* (x) { yield x + w[0]; })", "w.map(function* (x) { yield x + w[0]; })", "w.forEach(async x => { kept.push(x + w[0]); })"];
        for (const call of calls) {
            expect(await transform(system(`(row) => { const w = row[weights]; kept.push(${call}); }`, "readonly: true, components: { with: [weights] }"))).toContain("const w = copyArray$(row[weights]);");
            expect(await transform(writing(`const w = row[weights]; kept.push(${call});`))).toContain("failure: this system writes weights, an array of numbers its body holds as its storage, valid only while it runs, and a function inside the system holds it");
        }
        expect(await transform(`function each(values) { values.forEach(async () => { kept.push(values[0]); }); }\n${writing("each(row[weights]);")}`)).toContain("a function inside it holds it");
    });

    test("name the global Array in what the build writes only where something declares another", async () => {
        const body = "(row) => { kept.push(row[weights], row[weights].filter(x => x > 1), row[weights].map(x => x)); }";
        const reads = "readonly: true, components: { with: [weights] }";
        expect(await transform(system(body, reads))).not.toContain("globalThis.Array");
        expect(await transform(`class Array {}\n${system("(row) => { row[weights].sort(); }")}`)).toContain("globalThis.Array.prototype.sort.call(row[weights])");
        for (const code of [await transform(`class Array {}\n${system(body, reads)}`), await transform(system(body.replace("{ ", "{ const Array = null; "), reads))]) {
            expect(code).toContain("globalThis.Array.prototype.filter.call(row[weights], x => x > 1)");
            expect(code).not.toMatch(/(?<!globalThis\.)\bArray(\.|\()/);
        }
    });

    const copyIt = "copy it with Array.from(...) to keep it";
    test.each([
        ["kept.push(row[weights]);", copyIt, "kept.push(Array.from(row[weights]));"],
        ["kept.push(row[bodies]);", copyIt, "kept.push(Array.from(row[bodies]));"],
        ["return resources[spectrum];", copyIt, "return Array.from(resources[spectrum]);"],
        ["const w = row[weights]; kept.push(() => w[0]);", copyIt, "const w = Array.from(row[weights]); kept.push(() => w[0]);"],
        ["const b = row[bodies]; kept.push(() => b[0].mass);", copyIt, "const b = Array.from(row[bodies]); kept.push(() => b[0].mass);"],
        ["kept.push(row[weights].entries());", copyIt, "kept.push(Array.from(row[weights]).entries());"],
        ["row[weights].map((x, i, all) => all);", copyIt, "Array.from(row[weights]).map((x, i, all) => all);"],
        ["keep(row[weights]);", copyIt, "keep(Array.from(row[weights]));"],
        ["keep(row[bodies]);", copyIt, "keep(Array.from(row[bodies]));"],
        ["slice(row[weights]);", copyIt, "slice(Array.from(row[weights]));"],
        ["sort(row[weights]);", "give its sort a comparison", "sortBy(row[weights]);"],
        ["kept.push(row[weights].concat([1]));", "spread it into an array first", "kept.push([...row[weights]].concat([1]));"],
        ["row[weights].push(1);", "assign it a whole new value instead", "row[weights] = [...row[weights], 1];"],
        ["row[bodies].pop();", "assign it a whole new value instead", "row[bodies] = Array.from(row[bodies]).slice(0, -1);"],
        ["row[weights].length = 0;", "assign it a whole new value instead", "row[weights] = [];"],
        ["row[bodies].sort((a, b) => a.mass - b.mass);", "assign it a sorted copy", "row[bodies] = Array.from(row[bodies]).sort((a, b) => a.mass - b.mass);"],
        ["const { [weights]: { slice: s } } = row;", "or read it as row[weights]", "const w = row[weights]; kept.push(w[0]);"],
        ["let i = 0; row[bodies][i++].mass += 1;", "`values[i].a = values[i].a + …`", "let i = 0; row[bodies][i].mass = row[bodies][i].mass + 1; i++;"],
        ["let i = 0; row[bodies][i++].mass++;", "`values[i].a = values[i].a + 1`", "let i = 0; row[bodies][i].mass = row[bodies][i].mass + 1; i++;"],
    ])("the failure of `%s` says %s, which works", async (wrong, advice, right) => {
        const functions = `function keep(values) { kept.push(values); }
function slice(values) { return values.slice(1); }
function sort(values) { values.sort(); }
function sortBy(values) { values.sort((a, b) => a - b); }
`;
        const failed = await transform(`${functions}${writing(wrong)}`);
        expect(failed).toMatch(/^failure: /);
        expect(failed).toContain(advice);
        if (wrong.includes("bodies") && advice === copyIt) expect(failed).toContain("this system writes bodies, an array of structs its body holds");
        const code = await transform(`${functions}${writing(right)}`);
        expect(code).not.toContain("failure");
        parse(code);
    });

    test("a kernel required to compile fails for Array.from, and one tried runs as written", async () => {
        const body = "row => { row[weights][0] = Array.from(row[weights]).length; }";
        expect(await transform(`export const s = System.create({ kernel: true, components: { with: [weights] } }, ${body});\n`)).toMatch(/^failure: /);
        const tried = await transform(`export const s = System.create({ components: { with: [weights] } }, ${body});\n`);
        expect(tried).toContain("Array.from(row[weights]).length");
        expect(tried).not.toContain("attachKernel$");
    });

    test("give what a call making a new array gives as an array", async () => {
        const mapped = await transform(system("(row) => { kept.push(row[weights].map(x => x * 2), row[weights].slice(1)); }", "readonly: true, components: { with: [weights] }"));
        expect(mapped).toContain("kept.push(mapArray$(row[weights], x => x * 2), Array.prototype.slice.call(row[weights], 1))");
        expect(mapped).toContain("function mapArray$(values, f) {");
        expect(await transform(system("(row) => { row[weights].sort(); }"))).toContain("Array.prototype.sort.call(row[weights])");
    });

    test("compile a kernel reading and writing one, and run a body replacing one whole as written", async () => {
        expect(await transform("export const k = System.create({ kernel: true, components: { with: [weights] } }, (row) => { row[weights][0] = 1; });\n"))
            .toContain("attachKernel$");
        expect(await transform("export const k = System.create({ kernel: true, components: { with: [weights] } }, (row) => { row[weights] = [1]; });\n"))
            .toContain("failure: a kernel writes an array of numbers' elements in place, keeping its length");
        expect(await transform("export const k = System.create({ components: { with: [weights, order] } }, (row) => { row[weights] = [row[order]]; });\n"))
            .not.toContain("attachKernel");
    });

    test("rewrite a struct's member at an index to a store of that leaf alone, and a read of one to a load", async () => {
        const written = await transform(system("(row) => { const values = row[bodies]; for (let i = 0; i < values.length; i++) values[i].mass = values[i].position[2]; }", "kernel: false, components: { with: [bodies] }"));
        expect(written).not.toContain("values[i].mass");
        expect(written).not.toContain("values[i].position[2]");
        expect(written).toMatch(/leafStore\$\d+\(values, i, leafRead\$\d+\(values, i\)\)/);
        expect(written).toContain("mutate: [bodies]");
    });

    test("give an element of an array of structs used whole as a copy, and fail the build where a writing system lets one escape", async () => {
        const read = await transform(system("(row) => { kept.push(row[bodies][1]); }", "readonly: true, components: { with: [bodies] }"));
        expect(read).toMatch(/kept\.push\(elementRead\$\d+\(row\[bodies\], 1\)\)/);
        expect(await transform(system("(row) => { row[bodies][0].mass = 1; kept.push(row[bodies]); }", "kernel: false, components: { with: [bodies] }")))
            .toContain("failure: this system writes bodies");
    });
});

/** The body of the system `s` as the build rewrote it, without the module's functions after it. */
const bodyOf = (code: string): string => /export const s = [\s\S]*?\n\n/.exec(code)?.[0] ?? code;

describe("whole values and tuples of arrays in bodies", () => {
    const writing = "kernel: false, components: { with: [bodies, weights] }";

    test("fuse a map of an array of structs into one loop over its record, each member read and stored as a leaf, in place where the callback reads only its element", async () => {
        const code = await transform(system("(row) => { row[bodies] = row[bodies].map(p => ({ position: [p.position[0], p.position[1], 0], mass: p.mass * 2, resting: p.resting })); }", writing));
        const body = bodyOf(code);
        expect(body).not.toContain(".map(");
        expect(body).not.toContain("copyArray$");
        // No object or array literal is built per element: each leaf is a store's argument.
        expect(body.slice(body.indexOf("terminal$"))).not.toMatch(/\(\{|\[p\./);
        expect(body).toMatch(/intoArray\$\(s\$\d+, s\$\d+\.length, true\)/);
        expect(body).toMatch(/elementStore\$\d+\(d\$\d+, i\$\d+, leafRead\$\d+\(s\$\d+, i\$\d+\), leafRead\$\d+\(s\$\d+, i\$\d+\), 0, leafRead\$\d+\(s\$\d+, i\$\d+\) \* 2, leafRead\$\d+\(s\$\d+, i\$\d+\)\)/);
        expect(body).toMatch(/row\[bodies\] = d\$\d+;/);
        expect(code).toMatch(/function elementStore\$\d+\(v, i, x0, x1, x2, x3, x4\)/);
    });

    test("fill a fresh record where the callback reads other elements or the array, and keep a callback it can't see as it was", async () => {
        const aliased = bodyOf(await transform(system("(row) => { row[bodies] = row[bodies].map((p, i) => [p.position[0] + row[bodies][0].mass, i, 0]); }", writing)));
        expect(aliased).toMatch(/intoArray\$\(s\$\d+, s\$\d+\.length, false\)/);
        expect(aliased).toContain("const i = i$");
        const opaque = bodyOf(await transform(`const f = p => p;\n${system("(row) => { row[bodies] = row[bodies].map(f); }", writing)}`));
        expect(opaque).toContain("copyArray$(row[bodies]).map(f)");
        const whole = bodyOf(await transform(system("(row) => { row[bodies] = row[bodies].map(p => p); }", writing)));
        expect(whole).toContain("copyArray$(row[bodies]).map(p => p)");
    });

    test("fuse a map of an array of numbers into one loop over its typed array", async () => {
        const body = bodyOf(await transform(system("(row) => { row[weights] = row[weights].map(x => x * 2); }", writing)));
        expect(body).not.toContain("mapArray$");
        expect(body).toMatch(/const x = s\$\d+\[i\$\d+\]; d\$\d+\[i\$\d+\] = \(x \* 2\);/);
        expect(body).toMatch(/intoArray\$\(s\$\d+, s\$\d+\.length, true\)/);
    });

    test("store an array literal of struct literals, and Array.from's, leaf by leaf into the record, a new one for a new length", async () => {
        const literal = bodyOf(await transform(system("(row) => { row[bodies] = [{ position: [1, 2, 3], mass: 4, resting: true }, { position: [5, 6, 7], mass: 8, resting: false }]; }", writing)));
        expect(literal).toMatch(/intoArray\$\(s\$\d+, 2, true\)/);
        expect(literal).toMatch(/elementStore\$\d+\(d\$\d+, 0, 1, 2, 3, 4, true\);/);
        expect(literal).toMatch(/elementStore\$\d+\(d\$\d+, 1, 5, 6, 7, 8, false\);/);
        const from = bodyOf(await transform(system("(row) => { row[bodies] = Array.from({ length: 3 }, (_, i) => ({ position: [i, 0, 0], mass: 1, resting: false })); }", writing)));
        expect(from).not.toContain("Array.from");
        expect(from).toMatch(/elementStore\$\d+\(d\$\d+, i\$\d+, i, 0, 0, 1, false\)/);
        const spread = bodyOf(await transform(system("(row) => { row[bodies] = [...row[bodies], { position: [1, 2, 3], mass: 4, resting: true }]; }", writing)));
        expect(spread).toMatch(/copyInto\$\(d\$\d+, \d+|copyInto\$\(d\$\d+, k\$\d+/);
        expect(spread).toMatch(/elementStore\$\d+\(d\$\d+, k\$\d+, 1, 2, 3, 4, true\)/);
    });

    test("store a tuple written into a struct of an array leaf by leaf, allocating no array, Vec3's arithmetic per leaf", async () => {
        const literal = bodyOf(await transform(system("(row) => { const values = row[bodies]; for (let i = 0; i < values.length; i++) values[i].position = [i, 2, 3]; }", writing)));
        expect(literal).toMatch(/elementStore\$\d+\(values, i, i, 2, 3\)/);
        expect(literal).not.toContain("[i, 2, 3]");
        const added = bodyOf(await transform(system("(row) => { const values = row[bodies]; const d = [1, 2, 3]; for (let i = 0; i < values.length; i++) values[i].position = Vec3.add(values[i].position, d); }", writing)));
        expect(added).not.toContain("Vec3.add");
        expect(added).toMatch(/elementStore\$\d+\(values, i, leafRead\$\d+\(values, i\) \+ d\[0\], leafRead\$\d+\(values, i\) \+ d\[1\], leafRead\$\d+\(values, i\) \+ d\[2\]\)/);
        const scaled = bodyOf(await transform(system("(row) => { const values = row[bodies]; for (let i = 0; i < values.length; i++) values[i].position = Vec3.scale(Vec3.negate(values[i].position), 2); }", writing)));
        expect(scaled).not.toContain("Vec3.");
        expect(scaled).toMatch(/elementStore\$\d+\(values, i, \(-leafRead\$\d+\(values, i\)\) \* 2,/);
    });

    test("fail the build for a GPU kernel giving an array a new length, which only the world's thread allocates", async () => {
        const failed = await transform('export const s = System.create({ kernel: "gpu", components: { with: [weights] } }, (row) => { row[weights] = [...row[weights], 1]; });\n');
        expect(failed).toContain("failure:");
        expect(failed).toContain("a GPU kernel writes an array's elements in place, keeping its length: the world's thread allocates a new one");
    });
});

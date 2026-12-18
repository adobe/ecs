// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { describe, expect, test } from 'vitest';
import { parseAst } from 'vite';
import { transformKernels } from './transform.js';
import { createLinker } from './link.js';
import { nodeCopies, ownCopy } from './paths.js';
import { estreeOf } from './estree.js';

const parse = (code: string) => estreeOf(parseAst(code));

const header = `import { System } from "ecs";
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
            arrays: file => new Map(file === "/test.js" ? [["weights", "numbers"], ["spectrum", "numbers"], ["bodies", "structs"]] as const : []),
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
        expect(captured).toContain("copyArray$(w)");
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

// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import type { Schema } from '../../interface/schema/schema.js';
import { describe, expect, test } from "vitest";
import { parseAst } from "vite";
import { estreeOf } from "./estree.js";
import { createLinker } from "./link.js";
import { nodeCopies, ownCopy } from "./paths.js";
import { rewritten, type Rewrite } from "./rewrites.js";
import { transformKernels } from "./transform.js";

const numbers: Schema = { type: "array", items: { type: "number", precision: 1 } };
const structs: Schema = { type: "array", items: { type: "object", properties: { position: { type: "array", items: { type: "number", precision: 1 }, minItems: 3, maxItems: 3 }, mass: { type: "number", precision: 1 }, resting: { type: "boolean" } }, required: ["position", "mass", "resting"] } };

const parse = (code: string) => estreeOf(parseAst(code));

const header = `import { Index, System } from "ecs";
const weights = Symbol();
const bodies = Symbol();
const order = Symbol();
const link = Symbol();
const kept = [];
`;

const declaration = "{ kernel: false, components: { with: [weights, bodies, order] }, lookup: { at: { index: byOrder }, near: { index: byOrder } } }";

/** One system of `body`, compiled in a module that parses, without the functions after it. */
const compile = async (body: string): Promise<string> => {
    const code = await compileModule(`export const s = System.create(${declaration}, (row, { commands, lookup, resources }) => { ${body} });\n`);
    return /export const s = [\s\S]*?\n\n/.exec(code)?.[0] ?? "";
};

/** The module of `statements` after the header, compiled, which parses; or the code from where it fails. */
const compileModule = async (statements: string): Promise<string> => {
    const source = `${header}${statements}`;
    const result = await transformKernels(source, "/test.js", parse, async specifier => specifier === "ecs" ? ownCopy : null,
        index => JSON.stringify(`kernel:${index}`), createLinker({
            packages: nodeCopies,
            schemas: file => ({ schemas: new Map<string, Schema>(file === "/test.js" ? [["weights", numbers], ["bodies", structs]] : []), files: [] }),
            resolve: async specifier => specifier === "ecs" ? ownCopy.index : { error: `${specifier} can't be resolved` },
            load: async () => ({ code: "" }),
        }, parse));
    if (result === null) throw new Error("nothing to rewrite");
    if ("failure" in result) return `failure at ${source.slice(result.failure.position)}`;
    parseAst(result.code);
    return result.code;
};

/** The names of what `code` calls that the build wrote, each once a call, in order. */
const calls = (code: string): readonly string[] => [...code.matchAll(/\b(\w+)\$\d*(?=\(| \?\?=)/g)].map(match => match[1] ?? "").filter(name => name !== "access" && name !== "terminal");

describe("rewrites nested in a body", () => {
    test.each([
        ["a lookup in filter", "kept.push(row[weights].filter(x => lookup.at(x).length > 0));", ["lookup"], "Array.prototype.filter.call(row[weights], x => lookup$0(lookup.at, x).length > 0)"],
        ["a lookup in map", "kept.push(row[weights].map(x => lookup.at(x).length));", ["mapArray", "lookup"], "mapArray$(row[weights], x => lookup$0(lookup.at, x).length)"],
        ["lookups in toSorted", "kept.push(row[weights].toSorted((a, b) => lookup.at(a).length - lookup.near(b).length));", ["lookup", "lookup"],
            "Array.prototype.toSorted.call(row[weights], (a, b) => lookup$0(lookup.at, a).length - lookup$1(lookup.near, b).length)"],
        ["a spawn in map", "row[weights].map(x => { commands.spawn([order])({ [order]: x }); return x; });", ["mapArray", "spawn", "list", "archetype"],
            "mapArray$(row[weights], x => { spawn$1(commands, (list$0 ??= archetype$([order])), x); return x; })"],
        ["an add in filter", "row[weights].filter(x => { commands.add(x, [order], { [order]: x }); return true; });", ["spawn", "list", "archetype"], "spawn$1(commands, x, (list$0 ??= archetype$([order])), x)"],
        ["a remove in filter", "row[weights].filter(x => { commands.remove(x, [order]); return true; });", ["list", "archetype"], "commands.remove(x, (list$0 ??= archetype$([order])))"],
        ["a despawnWhere in filter", "row[weights].filter(x => { commands.despawnWhere({ with: [order] }); return true; });", ["list"], "commands.despawnWhere((list$0 ??= { with: [order] }))"],
        ["an array's call in an array's call", "kept.push(row[weights].filter(x => row[weights].map(y => y + x).length > lookup.at(x).length));", ["mapArray", "lookup"],
            "Array.prototype.filter.call(row[weights], x => mapArray$(row[weights], y => y + x).length > lookup$0(lookup.at, x).length)"],
        ["an array's call in a lookup", "kept.push(lookup.at(row[weights].filter(x => x > 1).length));", ["lookup"], "lookup$0(lookup.at, Array.prototype.filter.call(row[weights], x => x > 1).length)"],
        ["an array's call in a spawn", "commands.spawn([weights])({ [weights]: row[weights].map(x => x + 1) });", ["spawn", "list", "archetype", "mapArray"],
            "spawn$1(commands, (list$0 ??= archetype$([weights])), mapArray$(row[weights], x => x + 1))"],
        ["a lookup in a lookup", "kept.push(lookup.at(lookup.near(1).length));", ["lookup", "lookup"], "lookup$0(lookup.at, lookup$1(lookup.near, 1).length)"],
        ["a lookup in a spawn", "commands.spawn([order])({ [order]: lookup.at(1).length });", ["spawn", "list", "archetype", "lookup"], "spawn$2(commands, (list$0 ??= archetype$([order])), lookup$1(lookup.at, 1).length)"],
        ["a spawn in a lookup", "kept.push(lookup.at(commands.spawn([order])({ [order]: 1 })));", ["lookup", "spawn", "list", "archetype"], "lookup$1(lookup.at, spawn$2(commands, (list$0 ??= archetype$([order])), 1))"],
        ["a spawn in a spawn", "commands.spawn([link])({ [link]: commands.spawn([order])({ [order]: 1 }) });", ["spawn", "list", "archetype", "spawn", "list", "archetype"],
            "spawn$2(commands, (list$0 ??= archetype$([link])), spawn$3(commands, (list$1 ??= archetype$([order])), 1))"],
        ["a copied array's call", "kept.push(row[bodies].map(b => lookup.at(b.mass).length));", ["copyArray", "lookup"], "copyArray$(row[bodies]).map(b => lookup$0(lookup.at, b.mass).length)"],
        ["a struct's member in a lookup", "kept.push(lookup.at(row[bodies][0].mass).length);", ["lookup", "leafRead"], "lookup$0(lookup.at, leafRead$0(row[bodies], 0))"],
        ["a lookup in a struct's store", "row[bodies][0].mass = lookup.at(1).length;", ["leafStore", "lookup"], "leafStore$0(row[bodies], 0, lookup$0(lookup.at, 1).length)"],
    ])("%s compose", async (_, body, names, expected) => {
        const code = await compile(body);
        expect(code).toContain(expected);
        expect(calls(code)).toEqual(names);
    });

    test("a whole array written fills its storage with a lookup of a mapped element's members", async () => {
        const code = await compile("row[bodies] = row[bodies].map(b => ({ mass: lookup.at(b.mass).length + b.size, size: row[weights].map(x => x + b.size).length }));");
        expect(code).toMatch(/elementStore\$\d+\(d\$\d+, i\$\d+, lookup\$0\(lookup\.at, leafRead\$\d+\(s\$\d+, i\$\d+\)\)\.length \+ leafRead\$\d+\(s\$\d+, i\$\d+\), mapArray\$\(row\[weights\], x => x \+ leafRead\$\d+\(s\$\d+, i\$\d+\)\)\.length\)/);
        expect(code).not.toContain("b.");
    });

    test("a system made in a body that spawns is rewritten as one made in any other", async () => {
        const code = await compile("commands.spawn([order])({ [order]: 1 }); kept.push(System.create(context => { context.commands.spawn([link])({ [link]: 2 }); }));");
        expect(code).toMatch(/spawn\$\d+\(commands, \(list\$\d+ \?\?= archetype\$\(\[order\]\)\), 1\)/);
        expect(code).toMatch(/spawn\$\d+\(context\.commands, \(list\$\d+ \?\?= archetype\$\(\[link\]\)\), 2\)/);
    });

    test.each([
        ["arguments in parentheses", "kept.push(row[weights].slice((1), 2));", "Array.prototype.slice.call(row[weights], 1, 2)"],
        ["a sequence as an array's call's argument", "kept.push(row[weights].with(0, (1, 2)));", "Array.prototype.with.call(row[weights], 0, (1, 2))"],
        ["a sequence as a map's callback", "kept.push(row[weights].map((1, x => x)));", "mapArray$(row[weights], (1, x => x))"],
        ["a sequence giving an array", "kept.push((1, row[weights]).map(x => x));", "mapArray$((1, row[weights]), x => x)"],
        ["a sequence copied", "kept.push((1, row[weights]));", "copyArray$((1, row[weights]))"],
        ["a sequence as a spawn's value", "commands.spawn([order])({ [order]: (1, 2) });", "archetype$([order])), (1, 2))"],
        ["a sequence as an add's entity", "commands.add((1, 2), [order], { [order]: 3 });", "(commands, (1, 2), "],
        ["a sequence as a lookup's key", "kept.push(lookup.at((1, 2)));", "(lookup.at, (1, 2))"],
        ["a sequence stored in a struct's member", "row[bodies][0].mass = (1, 2);", "(row[bodies], 0, (1, 2))"],
        ["a sequence written in a whole struct", "row[bodies] = [{ mass: (1, 2), size: 3 }];", ", 0, (1, 2), 3)"],
        ["an array in a shorthand property", "const w = row[weights]; kept.push({ w });", "kept.push({ w: copyArray$(w) })"],
        ["an array in a shorthand property of a struct", "const size = row[weights]; row[bodies] = [{ mass: 1, size }];", ", 0, { mass: 1, size: copyArray$(size) })"],
        ["an array destructured into its elements", "const { [weights]: [x, ...others] } = row; kept.push(x, others);", "const { [weights]: [x, ...others] } = row; kept.push(x, others);"],
        ["an array destructured into its length", "const { [weights]: { length } } = row; kept.push(length);", "const { [weights]: { length } } = row;"],
        ["an array destructured into a name", "const { [weights]: all } = row; kept.push(all[0]);", "const { [weights]: all } = row; kept.push(all[0]);"],
        ["an array destructured into a name with a default", "const { [weights]: all = [] } = row; kept.push(all);", "const { [weights]: all = [] } = row; kept.push(copyArray$(all));"],
        ["every use that may keep an array", "const w = row[weights]; kept.push(w); kept.push(w); kept.push(w[0]);", "const w = row[weights]; kept.push(copyArray$(w)); kept.push(copyArray$(w)); kept.push(w[0]);"],
        ["an array's elements and length as a command's values", "commands.spawn([order, link])({ [order]: row[weights].length, [link]: row[weights][0] });", "row[weights].length, row[weights][0])"],
        ["an array either of two values gives", "kept.push(row[weights] ?? row[weights]);", "kept.push(copyArray$(row[weights] ?? row[weights]))"],
        ["an array a function holds", "const w = row[weights]; kept.push(() => w[0]);", "const w = copyArray$(row[weights]); kept.push(() => w[0]);"],
    ])("%s keep what they mean", async (_, body, expected) => {
        expect(await compile(body)).toContain(expected);
    });

    test("statements of sequences stay as written", async () => {
        expect(await compile("kept.push(1)\nkept.push(2), kept.push(row[weights].slice(1))")).toContain("kept.push(1)\nkept.push(2), kept.push(Array");
    });

    test("an array's elements and length read into an object count as no write, and in a pattern as one", async () => {
        const read = await compile("kept.push({ [order]: row[weights][0], size: row[weights].length, mass: row[bodies][0].mass });");
        expect(read).toContain("size: row[weights].length");
        expect(read).not.toContain("mutate");
        expect(await compile("({ a: row[weights][0] } = kept);")).toContain("mutate: [weights]");
        expect(await compileModule(`export const s = System.create(${declaration}, (row) => { ({ a: row[weights].length } = kept); });\n`)).toMatch(/^failure at row\[weights\]\.length/);
    });

    test("an array destructured into a name is written through it, resources' too", async () => {
        expect(await compile("const { [weights]: all } = row; all[0] = 1;")).toContain("mutate: [weights]");
        expect(await compile("const { [weights]: all } = resources; kept.push(all[0]);")).toContain("const { [weights]: all } = resources; kept.push(all[0]);");
    });

    test("an array destructured into what the build can't follow fails", async () => {
        for (const pattern of ["{ slice }", "kept", "w"]) {
            const body = pattern === "w" ? "let { [weights]: w } = row; w = 1;" : pattern === "kept" ? "{ const { [weights]: kept } = row; } { const { [weights]: kept } = row; }" : `const { [weights]: ${pattern} } = row;`;
            expect(await compileModule(`export const s = System.create(${declaration}, (row) => { ${body} });\n`)).toMatch(/^failure at \[weights\]: /);
        }
    });

    test("a module keeps its lines, its hashbang and its directives, with what it adds before the comments of its first statement", async () => {
        const source = `#!/usr/bin/env node\n"use strict";\n// A comment.\nimport { System } from "ecs";\nconst order = Symbol();\nexport const s = System.create(({ commands }) => {\n    commands.spawn([order])({ [order]: 1 });\n});\nconsole.log("last");\n`;
        const result = await transformKernels(source, "/test.js", parse, async specifier => specifier === "ecs" ? ownCopy : null, () => "");
        const code = result !== null && "code" in result ? result.code : "";
        parseAst(code);
        const lines = code.split("\n");
        const written = source.split("\n");
        expect(lines.slice(0, 2)).toEqual(written.slice(0, 2));
        expect(lines[2]).toMatch(/^import \{ prepareSpawn as prepareSpawn\$ \} from "[^"]+"; const spawn\$1 = .*; \/\/ A comment\.$/);
        expect(lines[3]).toBe(written[3]);
        expect(lines[4]).toBe(written[4]);
        expect(lines[6]).toContain("spawn$1(commands");
        expect(lines[8]).toBe(`console.log("last");`);
    });

    /** The line each of `markers` is on in `code`. */
    const linesOf = (code: string, markers: readonly string[]): readonly number[] => markers.map(marker => code.slice(0, code.indexOf(marker)).split("\n").length);

    test.each([
        ["a spawn", "commands.spawn([\n    order,\n])({\n    [order]: 1,\n});"],
        ["an add", "commands.add(\n    1,\n    [order],\n    { [order]: 1 },\n);"],
        ["a lookup returned", "if (kept.length > 0) return lookup.at(\n    1,\n).length;"],
        ["a spawn in an array's call, without semicolons", "const made = row[weights].map(\n    x => commands.spawn([order])({\n        [order]: x,\n    }),\n)\nkept.push(made)"],
        ["a list, in a template", "kept.push(`${commands.remove(1, [\n    order,\n])}`);"],
        ["a whole array's literal", "row[weights] = [\n    1,\n    2,\n];"],
        ["a whole array's Array.from", "row[bodies] = Array.from({\n    length: 2,\n}, (_, i) => ({\n    mass: i,\n    size: 1,\n}));"],
        ["a whole array's map", "row[bodies] = row[bodies].map(b => ({\n    mass: b.mass,\n    size: 1,\n}));"],
        ["a struct written whole", "row[bodies][0] = {\n    mass: 1,\n    size: 2,\n};"],
    ])("%s over several lines moves none after it", async (_, body) => {
        const statements = `export const s = System.create(${declaration}, (row, { commands, lookup, resources }) => {\n${body}\nkept.push("after");\n});\nconsole.log("last");\n`;
        const markers = [`kept.push("after")`, `console.log("last")`];
        expect(linesOf(await compileModule(statements), markers)).toEqual(linesOf(header + statements, markers));
    });

    test("a kernel's description moves no line after it", async () => {
        const statements = `export const k = System.create({ kernel: true, components: { with: [order] } }, row => {\n    row[order] = 1;\n});\nconsole.log("last");\n`;
        const code = await compileModule(statements);
        expect(code).toContain("attachKernel$(");
        expect(linesOf(code, [`console.log("last")`])).toEqual(linesOf(header + statements, [`console.log("last")`]));
    });

    test("what a module's bodies call goes before the comments of its first statement, after its directives", async () => {
        const compiled = async (before: string): Promise<string> => {
            const source = `${before}export function f() {}\nimport { System } from "ecs";\nconst order = Symbol();\nexport const s = System.create(({ commands }) => { commands.spawn([order])({ [order]: 1 }); });\n`;
            const result = await transformKernels(source, "/test.js", parse, async specifier => specifier === "ecs" ? ownCopy : null, () => "");
            const code = result !== null && "code" in result ? result.code : "";
            parseAst(code);
            expect(linesOf(code, ["export function f"])).toEqual(linesOf(source, ["export function f"]));
            return code.replace(/import \{ prepareSpawn .*?\(\(\) => \[order\]\)\); /, "<added>");
        };
        expect(await compiled("/* @__NO_SIDE_EFFECTS__ */ ")).toMatch(/^<added>\/\* @__NO_SIDE_EFFECTS__ \*\/ export function f/);
        expect(await compiled("#!/usr/bin/env node\n// One.\n/* @__NO_SIDE_EFFECTS__ */\n")).toMatch(/^#!\/usr\/bin\/env node\n<added>\/\/ One\.\n\/\* @__NO_SIDE_EFFECTS__ \*\/\nexport function f/);
        expect(await compiled(`"use strict"; // Strict.\n`)).toMatch(/^"use strict"; <added>\/\/ Strict\.\nexport/);
        expect(await compiled(`"use strict" // Strict.\n`)).toMatch(/^"use strict" ; <added>\/\/ Strict\.\nexport/);
    });

    test("a failure inside others names its place in the code as written", async () => {
        expect(await compileModule(`export const s = System.create(${declaration}, (row, { lookup }) => { row[weights].filter(x => lookup.at(row[weights].push(x)).length > 0); });`))
            .toMatch(/^failure at row\[weights\]\.push\(x\)/);
    });

    test("a body two systems are given by name is rewritten once", async () => {
        const code = await compileModule(`const fill = (row) => { row[weights] = Array.from({ length: 2 }, (_, i) => i)\n};
export const a = System.create(${declaration}, fill);\nexport const b = System.create(${declaration}, fill);\nexport const c = System.create(${declaration}, (row) => { row[weights][0] = 1; });\n`);
        expect(code.match(/intoArray\$\(s\$/g)?.length).toBe(1);
    });
});

describe("rewritten", () => {
    const code = "a(b(c), d)";
    /** Puts `name` around the code from `start` to `end`. */
    const around = (start: number, end: number, name: string): Rewrite => ({ start, end, text: slice => `${name}<${slice(start, end)}>` });
    const outer = around(0, 10, "A");
    const middle = around(2, 6, "B");
    const inner = around(4, 5, "C");

    test("makes each inside those around it, in whatever order they're given", () => {
        for (const rewrites of [[outer, middle, inner], [inner, middle, outer], [middle, outer, inner]]) {
            expect(rewritten(code, rewrites)).toBe("A<a(B<b(C<c>)>, d)>");
        }
        expect(rewritten(code, [])).toBe(code);
    });

    test("makes a later one of the same range around an earlier one", () => {
        expect(rewritten(code, [middle, around(2, 6, "D")])).toBe("a(D<B<b(c)>>, d)");
    });

    test("makes those inside a part another takes apart, and those it adds for its own text", () => {
        const apart: Rewrite = { start: 0, end: 10, text: slice => `[${slice(4, 5)}, ${slice(8, 9)}]` };
        expect(rewritten(code, [apart, middle, inner])).toBe("[C<c>, d]");
        const adding: Rewrite = { start: 0, end: 10, text: slice => slice(2, 6, [{ start: 4, end: 5, text: () => "x" }]) + slice(4, 5) };
        expect(rewritten(code, [adding, middle])).toBe("B<b(x)>c");
    });

    test("throws for two that cross, and for a slice that cuts one or leaves its own range", () => {
        expect(() => rewritten(code, [around(0, 5, "A"), around(4, 6, "B")])).toThrow("internal: rewrites cross at 4–6");
        expect(() => rewritten(code, [{ start: 0, end: 10, text: slice => slice(0, 4) }, middle])).toThrow("internal: rewrites cross at 2–6");
        expect(() => rewritten(code, [{ start: 2, end: 6, text: slice => slice(0, 6) }])).toThrow("internal: a rewrite of 2–6 reads 0–6");
    });
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { describe, expect, test } from "vitest";
import { parseAst } from "vite";
import { estreeOf } from "./estree.js";
import { createLinker } from "./link.js";
import { nodeCopies, ownCopy } from "./paths.js";
import { rewritten, type Rewrite } from "./rewrites.js";
import { transformKernels } from "./transform.js";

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
            arrays: file => new Map(file === "/test.js" ? [["weights", "numbers"], ["bodies", "structs"]] as const : []),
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

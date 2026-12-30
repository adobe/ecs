// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createMemoryCompiler, type MemoryCompiled, type MemoryCompiler } from './memory-compiler.js';
import { wasmHost } from './oxc.test-helper.js';

const root = fileURLToPath(new URL("../../..", import.meta.url)).replace(/\/$/, "");
const filesIn = (folder: string, extension: string): readonly string[] =>
    readdirSync(`${root}/${folder}`, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(extension)).map(file => `${root}/${folder}/${file}`);

const keys = `import { World, type F32 } from "@adobe/ecs";
export const gravity = Symbol();
export const debug = Symbol();
export const mode = Symbol();
export const nothing = Symbol();
export const speed = Symbol();
export const side = Symbol();
export const Written = [speed, gravity] as const;
type Named = 3;
export const named = Symbol();
declare module "@adobe/ecs" {
    interface Resources {
        [gravity]: { type: -9.8; default: -9.8 };
        [debug]: { type: true };
        [mode]: { type: "all" };
        [nothing]: { type: null };
        [named]: { type: Named };
        [speed]: { type: F32 };
        [side]: { type: "left" | "right"; default: "left" };
    }
}
`;
const files = new Map([
    ...[`${root}/package.json`, ...filesIn("src/interface", ".ts"), `${root}/src/index.ts`, ...filesIn("dist", ".js")].map(file => [file, readFileSync(file, "utf8")] as const),
    ["/app/package.json", `{ "name": "app", "type": "module" }`],
    ["/app/node_modules/@adobe/ecs/package.json", readFileSync(`${root}/package.json`, "utf8")],
    ["/app/keys.ts", keys],
    // As a library's build in library mode leaves its declarations.
    ["/app/node_modules/library/package.json", `{ "name": "library", "version": "1.0.0", "type": "module", "exports": "./index.js" }`],
    ["/app/node_modules/library/index.js", `const limit = Symbol();
const record = (key, kind, declaration) => { (globalThis[Symbol.for("@adobe/ecs/declarations@1")] ??= new Map()).set(key, { kind, declaration }); };
record(limit, "resource", { type: { "const": -4 }, default: -4 });
export { limit };
`],
]);
for (const [file, text] of [...files]) if (file.startsWith(`${root}/`)) files.set(file.replace(root, "/app/node_modules/@adobe/ecs"), text);

let compiler: MemoryCompiler;
beforeAll(async () => {
    const { parse, strip } = await wasmHost();
    compiler = createMemoryCompiler({ files, packageRoot: "/app/node_modules/@adobe/ecs", parse, strip });
}, 60000);

const imports = `import { System } from "@adobe/ecs";
import * as Keys from "./keys.js";
import { debug, gravity, mode, named, nothing, side, speed } from "./keys.js";
import { limit } from "library";
`;
const compile = (code: string): Promise<MemoryCompiled> => compiler.compile("/app/systems.ts", `${imports}${code}`, index => JSON.stringify(`kernel:${index}`));
const outcome = async (code: string): Promise<string> => {
    const compiled = await compile(code);
    return "failure" in compiled ? compiled.failure : "compiled";
};
const per = (statements: string, context = "{ resources }"): string => `export const system = System.create((${context}) => { ${statements} });`;
const assigned = (name: string, value: string, widened: string): string => `${name}'s declared type is one value, ${value}, so nothing assigns it: widen its type${widened}, for it to change`;
const gravityAssigned = assigned("gravity", "-9.8", ", as to `number`");

describe("assigning a resource whose declared type is one value", () => {
    it("fails the build at the assignment, naming the resource and its value", async () => {
        const statement = "const x = 1; resources[gravity] = -9.8;";
        const compiled = await compile(`\n${per(statement)}`);
        const line = per(statement);
        expect(compiled).toEqual({ failure: gravityAssigned, location: { line: imports.split("\n").length + 1, column: line.indexOf("gravity") + 1 } });
    });

    it.each([
        ["debug", "true", ", as to `boolean`"], ["mode", `"all"`, ", as to `string`"], ["nothing", "null", ""], ["named", "3", ", as to `number`"], ["limit", "-4", ", as to `number`"],
        ["Keys.gravity", "-9.8", ", as to `number`"],
    ])("%s, whose one value is %s", async (name, value, widened) => {
        expect(await outcome(per(`resources[${name}] = other;`))).toBe(assigned(name, value, widened));
    });

    it.each([
        "resources[gravity] += 1;", "resources[gravity] ??= 1;", "resources[gravity]++;", "--resources[gravity];", "[resources[gravity]] = [1];", "[...resources[gravity]] = [1];",
        "({ a: resources[gravity] } = { a: 1 });", "({ a: resources[gravity] = 2 } = {});", "for (resources[gravity] of [1]) {}",
        "(resources as any)[gravity] = 1;", "const held = resources; held[gravity] = 1;", "const later = () => { resources[gravity] = 1; }; later();",
    ])("by %s", async statement => {
        expect(await outcome(per(statement))).toBe(gravityAssigned);
    });

    it.each([
        ["through its context", per("context.resources[gravity] = 1;", "context")],
        ["in a body given by name", "const body = ({ resources }) => { resources[gravity] = 1; };\nexport const system = System.create({}, body);"],
        ["in a body run over rows", "export const system = System.create({ kernel: false, components: { with: [] } }, (row, { resources }) => { resources[gravity] = 1; });"],
        ["in a body tried as a kernel", "export const system = System.create({ components: { with: [] } }, (row, { resources }) => { resources[gravity] = 1; });"],
        ["in a kernel", "export const system = System.create({ kernel: true, components: { with: [] } }, (row, { resources }) => { resources[gravity] = 1; });"],
        ["in a readonly system", "export const system = System.create({ readonly: true }, ({ resources }) => { resources[gravity] = 1; });"],
        ["in an exited system", "export const system = System.exited({ with: [] }, (row, { resources }) => { resources[gravity] = 1; });"],
        ["in a system a function makes", "export const make = () => System.create(({ resources }) => { resources[gravity] = 1; });"],
        ["listed in resources write", "export const system = System.create({ resources: { write: [speed, gravity] } }, () => {});"],
        ["in a constant list in resources write", "const list = [speed, gravity];\nexport const system = System.create({ resources: { write: list } }, () => {});"],
        ["in a list spread in resources write", "const list = [gravity];\nexport const system = System.create({ resources: { write: [...list, speed] } }, () => {});"],
        ["in an imported list in resources write", "export const system = System.create({ resources: { write: Keys.Written } }, () => {});"],
        ["in the resources of spawnTables", per("commands.spawnTables([], { resources: { [speed]: 1, [gravity]: 1 } });", "{ commands }")],
    ])("%s", async (_, code) => {
        expect(await outcome(code)).toBe(gravityAssigned);
    });

    it("by reducing into it, in a body or a declaration, or declaring it reduced", async () => {
        const reduced = gravityAssigned.replace("assigns", "reduces into");
        expect(await outcome(per("reduce[gravity](1);", "{ reduce }"))).toBe(reduced);
        expect(await outcome("export const system = System.create({ resources: { reduce: [gravity] } }, () => {});")).toBe(reduced);
        expect(await outcome("const list = [gravity];\nexport const system = System.create({ resources: { reduce: list } }, () => {});")).toBe(reduced);
        expect(await outcome(`const total = Symbol();\ndeclare module "@adobe/ecs" { interface Resources { [total]: { type: 5; reduce: "+" } } }`))
            .toBe("total's declared type is one value, 5, so nothing reduces into it: widen its type, as to `number`, for it to change");
    });

    it("leaves reads of it, and assignments of resources of several values and of names that hide it, as they were", async () => {
        expect(await outcome(per("resources[speed] = resources[gravity]; resources[side] = 'right'; const { [mode]: m } = resources; console.log(m, resources[debug]);"))).toBe("compiled");
        expect(await outcome(per("const gravity = speed; resources[gravity] = 1;"))).not.toContain("declared type is one value");
        expect(await outcome(per("const given = {}; given[gravity] = 1;"))).toBe("compiled");
    });
});

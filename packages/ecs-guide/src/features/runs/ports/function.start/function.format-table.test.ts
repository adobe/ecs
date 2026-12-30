// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Console } from "node:console";
import { Writable } from "node:stream";
import { expect, it } from "vitest";
import { formatTable } from "./function.format-table.js";

it("draws a table as node's console.table does", () => {
    let out = "";
    const stream = new Writable({ write: (chunk: unknown, _encoding, done) => { out += String(chunk); done(); } });
    const console = new Console({ stdout: stream, stderr: stream, inspectOptions: { breakLength: Infinity, compact: true } });
    const tables: readonly (readonly [unknown, readonly string[] | undefined])[] = [
        [[{ a: 1, b: "Y" }, { a: 22, c: true }], undefined], [[[1, 2], [3]], undefined], [{ x: { v: 1 }, y: { v: 2 } }, undefined], [[1, "s"], undefined],
        [[{ a: 1, b: 2 }], ["a"]], [5, undefined], [[{ a: 1 }, 2], undefined],
    ];
    for (const [data, only] of tables) {
        out = "";
        console.table(data, only === undefined ? undefined : [...only]);
        expect(formatTable(data, only)).toBe(out.replace(/\n$/, ""));
    }
});

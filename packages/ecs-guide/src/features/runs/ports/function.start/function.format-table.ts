// © 2026 Adobe. MIT License. See /LICENSE for details.
import { formatLine } from "./function.format-line.js";
import { inspect } from "./function.inspect.js";
import { tryRead } from "./function.try-read.js";
import { written } from "./function.written.js";

/** Rows of `data` as node's `console.table` draws them: an index column, a column per key, and `Values` for the rest. */
export const formatTable = (data: unknown, only?: readonly string[]): string => {
    if (typeof data !== "object" || data === null) return formatLine([data]);
    const columns: string[] = [];
    const rows: { readonly index: string; readonly cells: Map<string, string>; readonly value: string | null }[] = [];
    let values = false;
    const entries: [unknown, unknown][] = data instanceof Map ? [...data] : tryRead(() => Object.entries(data), []);
    for (const [index, row] of entries) {
        const cells = new Map<string, string>();
        let value: string | null = null;
        if (typeof row === "object" && row !== null) {
            for (const [key, cell] of tryRead(() => Object.entries(row), [])) {
                if (only !== undefined && !only.includes(key)) continue;
                if (!columns.includes(key)) columns.push(key);
                cells.set(key, inspect(cell, 1));
            }
        } else {
            value = inspect(row, 1);
            values = true;
        }
        rows.push({ index: written(index), cells, value });
    }
    const headers = ["(index)", ...columns, ...values ? ["Values"] : []];
    const table = rows.map(row => [row.index, ...columns.map(column => row.cells.get(column) ?? ""), ...values ? [row.value ?? ""] : []]);
    const widths = headers.map((header, column) => Math.max(header.length, ...table.map(cells => cells[column]?.length ?? 0)) + 2);
    const line = (left: string, middle: string, right: string): string => `${left}${widths.map(width => "─".repeat(width)).join(middle)}${right}`;
    const cellsOf = (cells: readonly string[]): string => `│${cells.map((cell, column) => ` ${cell.padEnd((widths[column] ?? 2) - 2)} `).join("│")}│`;
    return [line("┌", "┬", "┐"), cellsOf(headers), line("├", "┼", "┤"), ...table.map(cellsOf), line("└", "┴", "┘")].join("\n");
};

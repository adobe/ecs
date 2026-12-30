// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "../../model/index.js";
import { entryOf } from "./function.capture-console/function.entry-of.js";
import { fromDevServer } from "./function.capture-console/function.from-dev-server.js";
import { describeError } from "./function.describe-error.js";
import { formatLine } from "./function.format-line.js";
import { formatTable } from "./function.format-table.js";
import { inspect } from "./function.inspect.js";

/** What a run's console is captured from: its frame's console and global scope, or another for a test. */
type ConsoleScope = {
    readonly console: Console;
    readonly addEventListener: (type: "error" | "unhandledrejection", listener: (event: Event) => void) => void;
};

/**
 * Takes what the console writes, as node's console writes it, and errors nothing caught, as entries, still writing them
 * to the frame's console, and gives each turn's entries to `flush` together, once the turn's microtasks have run.
 */
export const captureConsole = (flush: (entries: readonly Entry[]) => void, scope: ConsoleScope = globalThis): (() => void) => {
    const { console } = scope;
    let pending: Entry[] = [];
    const take = (): void => {
        if (pending.length === 0) return;
        const entries = pending;
        pending = [];
        flush(entries);
    };
    const add = (entry: Entry): void => {
        if (fromDevServer(new Error().stack ?? "")) return;
        if (pending.length === 0) queueMicrotask(take);
        pending.push(entry);
    };
    /** Replaces one of the console's methods, keeping what it did. */
    const wrap = (name: "log" | "info" | "warn" | "error" | "debug" | "dir" | "table" | "assert" | "trace" | "count" | "countReset", entry: (...values: unknown[]) => Entry | null): void => {
        const original: unknown = Reflect.get(console, name);
        Reflect.set(console, name, (...values: unknown[]) => {
            const taken = entry(...values);
            if (taken !== null) add(taken);
            if (typeof original === "function") Reflect.apply(original, console, values);
        });
    };
    for (const level of ["log", "info", "warn", "error", "debug"] as const) wrap(level, (...values) => entryOf(level, values));
    wrap("dir", value => ({ level: "log", text: inspect(value) }));
    wrap("table", (data, only) => ({ level: "log", text: formatTable(data, Array.isArray(only) ? only.map(String) : undefined) }));
    wrap("assert", (condition, ...values) => condition ? null : { level: "error", text: values.length === 0 ? "Assertion failed" : `Assertion failed${typeof values[0] === "string" ? ": " : " "}${formatLine(values)}` });
    wrap("trace", (...values) => {
        const frames = (new Error().stack ?? "").split("\n").filter(line => line.trim().startsWith("at ")).slice(2);
        return { level: "log", text: [`Trace${values.length === 0 ? "" : `: ${formatLine(values)}`}`, ...frames].join("\n") };
    });
    const counts = new Map<string, number>();
    wrap("count", label => {
        const name = label === undefined ? "default" : String(label);
        const count = (counts.get(name) ?? 0) + 1;
        counts.set(name, count);
        return { level: "log", text: `${name}: ${count}` };
    });
    wrap("countReset", label => {
        counts.delete(label === undefined ? "default" : String(label));
        return null;
    });
    scope.addEventListener("error", event => add({ level: "uncaught", text: `Uncaught ${describeError(Reflect.get(event, "error") ?? Reflect.get(event, "message"))}` }));
    scope.addEventListener("unhandledrejection", event => add({ level: "uncaught", text: `Uncaught (in promise) ${describeError(Reflect.get(event, "reason"))}` }));
    return take;
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "./entry/entry.js";
import type { RunMessage } from "./run-message/run-message.js";

const levels: ReadonlySet<string> = new Set(["log", "info", "warn", "error", "debug", "uncaught"]);

const isEntries = (value: unknown): value is readonly Entry[] =>
    Array.isArray(value) && value.every(item => typeof item === "object" && item !== null && levels.has(String(Reflect.get(item, "level"))) && typeof Reflect.get(item, "text") === "string");

/** A message from a frame, checked, since any frame may post one; null for anything else. */
export const runMessageOf = (data: unknown): RunMessage | null => {
    if (typeof data !== "object" || data === null) return null;
    const run: unknown = Reflect.get(data, "run");
    if (typeof run !== "number") return null;
    switch (Reflect.get(data, "kind")) {
        case "logs": {
            const entries: unknown = Reflect.get(data, "entries");
            return isEntries(entries) ? { kind: "logs", run, entries } : null;
        }
        case "rendered": return { kind: "rendered", run };
        case "finished": return { kind: "finished", run };
        case "failed": return { kind: "failed", run };
        default: return null;
    }
};

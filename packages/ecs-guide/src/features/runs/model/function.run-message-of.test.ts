// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { runMessageOf, type RunMessage } from "./index.js";

it("reads back what a frame posts, and ignores messages that aren't a run's", () => {
    const messages: readonly RunMessage[] = [
        { kind: "logs", run: 1, entries: [{ level: "log", text: "a" }, { level: "uncaught", text: "Uncaught Error: b" }] },
        { kind: "rendered", run: 1 }, { kind: "finished", run: 1 }, { kind: "failed", run: 2 },
    ];
    for (const message of messages) expect(runMessageOf(JSON.parse(JSON.stringify(message)))).toEqual(message);
    for (const data of [null, "logs", { kind: "logs", run: "1", entries: [] }, { kind: "logs", run: 1, entries: [{ level: "shout", text: "" }] }, { kind: "other", run: 1 }]) {
        expect(runMessageOf(data)).toBeNull();
    }
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { latest } from "./index.js";

it("handles one request at a time, the newest, superseding those that waited", async () => {
    const events: string[] = [];
    let running = 0;
    let most = 0;
    const finish: (() => void)[] = [];
    const ask = latest<number>(async request => {
        running++;
        most = Math.max(most, running);
        events.push(`start ${request}`);
        await new Promise<void>(resolve => finish.push(resolve));
        events.push(`end ${request}`);
        running--;
    }, request => events.push(`superseded ${request}`));
    ask(1);
    ask(2);
    ask(3);
    ask(4);
    await Promise.resolve();
    finish.shift()?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    finish.shift()?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(events).toEqual(["start 1", "superseded 2", "superseded 3", "end 1", "start 4", "end 4"]);
    expect(most).toBe(1);
});

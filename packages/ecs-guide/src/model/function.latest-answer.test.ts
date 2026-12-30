// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { latestAnswer } from "./index.js";

it("answers only the newest request, one at a time: a reply to one asked before another is dropped", async () => {
    const asked: string[] = [];
    const replies: ((value: string) => void)[] = [];
    const answer = latestAnswer<string, string | null>(request => {
        asked.push(request);
        return new Promise(resolve => replies.push(resolve));
    }, null);
    const first = answer("a");
    const second = answer("b");
    const third = answer("c");
    await Promise.resolve();
    expect(asked).toEqual(["a"]);
    replies.shift()?.("for a");
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(asked).toEqual(["a", "c"]);
    replies.shift()?.("for c");
    expect(await third).toBe("for c");
});

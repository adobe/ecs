// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { describeError } from "./function.describe-error.js";

it("describes an error by its name and message, and anything else thrown as the console writes it", () => {
    expect(describeError(new TypeError("broken"))).toBe("TypeError: broken");
    expect(describeError(3)).toBe("3");
    expect(describeError("text")).toBe("text");
});

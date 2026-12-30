// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { checksTypesOnly } from "./function.checks-types-only.js";

it("knows a chapter's type test, which runs nothing, from its programs, which must export main", () => {
    expect([checksTypesOnly("traits.type-test.ts"), checksTypesOnly("traits.ts")]).toEqual([true, false]);
});

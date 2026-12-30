// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { kernelOf } from "./attach-kernel.js";

it("rejects a kernel lookup of a string, which kernels don't read, where the kernel is declared", async () => {
    await expect(import("./kernel-lookup.test-helper.js")).rejects.toThrow("a lookup reads label, a string, which kernels don't read yet");
});

it("fails the build of a kernel that doesn't match its schemas, at the line that doesn't", async () => {
    await expect(import("./kernel-path.test-helper.js")).rejects.toThrow("pair has no [2] a kernel reads: index its fields, or a tuple by its literal elements");
});

it("compiles an unflagged system whose body fits, and runs as written one whose kernel wouldn't match its schemas", async () => {
    const { doubled, labels } = await import("./kernel-tried.test-helper.js");
    expect(kernelOf(doubled)).toBeDefined();
    expect(kernelOf(labels)).toBeUndefined();
});

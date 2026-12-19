// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Gpu } from "@adobe/ecs";
import { draw } from "./index.js";

describe("comets' view", () => {
    it("reads each comet's trail by row and index, and the palette resource by index alone", () => {
        const code = Gpu.wgsl(draw);
        expect(code).toContain("fn cometTrail_length(row: u32) -> u32");
        expect(code).toContain("fn cometTrail(row: u32, index: u32) -> vec3<f32>");
        expect(code).toContain("fn cometPalette_length() -> u32");
        expect(code).toContain("fn cometPalette(index: u32) -> vec4<f32>");
    });
});

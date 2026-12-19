// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import type { F32, U8, Vec3 } from '../math/index.js';
import { System } from '../system/system.js';
import { wgsl } from './wgsl.js';

const trail = Symbol("wgslTest/trail");
const weights = Symbol("wgslTest/weights");
const shades = Symbol("wgslTest/shades");
const bodies = Symbol("wgslTest/bodies");
const samples = Symbol("wgslTest/samples");
const palette = Symbol("wgslTest/palette");
const levels = Symbol("wgslTest/levels");
const spectrum = Symbol("wgslTest/spectrum");

declare module '@adobe/ecs' {
    export interface Resources {
        [palette]: { type: readonly (readonly [F32, F32, F32, F32])[]; default: [] };
        [levels]: { type: readonly U8[]; default: [] };
        [spectrum]: { type: readonly number[]; default: [] };
    }
    export interface Components {
        [trail]: { type: readonly Vec3[] };
        [weights]: { type: readonly F32[] };
        [shades]: { type: readonly U8[] };
        [bodies]: { type: readonly { readonly position: Vec3; readonly mass: F32; readonly resting: boolean }[] };
        [samples]: { type: readonly number[] };
    }
}

describe("Gpu.wgsl of arrays", () => {
    it("reads each row's array by its address in the heap: its length, and each element at its stride", () => {
        const code = wgsl(System.render({ shader: { accessors: { points: trail, weight: weights } } }, () => {}));
        // The column holds each row's array's word address: its length, then its elements.
        expect(code).toContain("fn points_length(row: u32) -> u32 { return ecs_heap[ecs_heap[ecs_table.ecs_points + row]]; }");
        expect(code).toContain("fn points(row: u32, index: u32) -> vec3<f32> { let ecs_at = ecs_heap[ecs_table.ecs_points + row] + 1u + index * 3u; "
            + "return vec3<f32>(bitcast<f32>(ecs_heap[ecs_at]), bitcast<f32>(ecs_heap[ecs_at + 1u]), bitcast<f32>(ecs_heap[ecs_at + 2u])); }");
        expect(code).toContain("fn weight(row: u32, index: u32) -> f32 { let ecs_at = ecs_heap[ecs_table.ecs_weight + row] + 1u + index; return bitcast<f32>(ecs_heap[ecs_at]); }");
    });

    it("reads a struct's members by name, and narrow elements by their bytes", () => {
        const code = wgsl(System.render({ shader: { accessors: { body: bodies, shade: shades } } }, () => {}));
        expect(code).toMatch(/fn body_position\(row: u32, index: u32\) -> vec3<f32> \{ let ecs_at = ecs_heap\[ecs_table\.ecs_body \+ row\] \+ 1u \+ index \* 5u; /);
        expect(code).toMatch(/fn body_mass\(row: u32, index: u32\) -> f32 \{ .*bitcast<f32>\(ecs_heap\[ecs_at \+ 3u\]\)/);
        expect(code).toMatch(/fn body_resting\(row: u32, index: u32\) -> bool \{ .*\(\(ecs_heap\[ecs_at \+ 4u\] & 0xFFu\) != 0u\)/);
        expect(code).toContain("fn body_length(row: u32) -> u32");
        // A byte each: the element's word, shifted to its byte.
        expect(code).toMatch(/fn shade\(row: u32, index: u32\) -> u32 \{ let ecs_base = ecs_heap\[ecs_table\.ecs_shade \+ row\] \+ 1u; return \(ecs_heap\[ecs_base \+ \(index >> 2u\)\] >> \(\(index & 3u\) \* 8u\)\) & 0xFFu; \}/);
    });

    it("rejects an array of 8-byte numbers, which the GPU has no type for, saying how to declare it", () => {
        expect(() => System.render({ shader: { accessors: { sample: samples } } }, () => {})).toThrow(/"wgslTest\/samples"'s elements are 8-byte numbers, which WGSL has no type for: declare them F32/);
    });
});

describe("Gpu.wgsl of resource arrays", () => {
    it("reads a resource's array by the word its table record holds, with no row: its length, and each element", () => {
        const code = wgsl(System.render({ shader: { accessors: { points: trail }, resources: { color: palette, level: levels } } }, () => {}));
        expect(code).toContain("struct EcsTable { ecs_rows: u32, ecs_points: u32, ecs_color: u32, ecs_level: u32 }");
        expect(code).toContain("fn color_length() -> u32 { return ecs_heap[ecs_heap[ecs_table.ecs_color]]; }");
        expect(code).toContain("fn color(index: u32) -> vec4<f32> { let ecs_at = ecs_heap[ecs_table.ecs_color] + 1u + index * 4u; ");
        expect(code).toMatch(/fn level\(index: u32\) -> u32 \{ let ecs_base = ecs_heap\[ecs_table\.ecs_level\] \+ 1u; return \(ecs_heap\[ecs_base \+ \(index >> 2u\)\] >> \(\(index & 3u\) \* 8u\)\) & 0xFFu; \}/);
    });

    it("rejects a resource array of 8-byte numbers", () => {
        expect(() => System.render({ shader: { accessors: { points: trail }, resources: { sample: spectrum } } }, () => {})).toThrow(/"wgslTest\/spectrum"'s elements are 8-byte numbers/);
    });
});

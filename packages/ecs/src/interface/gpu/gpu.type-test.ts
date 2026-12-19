// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Component } from '../component/component.js';
import type { Gpu } from '../index.js';
import { System } from '../system/system.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const tint = Symbol("gpuTypeTest/tint");
const trail = Symbol("gpuTypeTest/trail");
const names = Symbol("gpuTypeTest/names");
const palette = Symbol("gpuTypeTest/palette");
const title = Symbol("gpuTypeTest/title");
declare module '@adobe/ecs' {
    export interface Resources {
        [palette]: { type: readonly (readonly [number, number, number, number])[]; default: [] };
        [title]: { type: string; default: "" };
    }
    export interface Components {
        [tint]: { type: number };
        [trail]: { type: readonly (readonly [number, number, number])[] };
        [names]: { type: readonly string[] };
    }
}

declare const wgsl: typeof Gpu.wgsl;
declare const layout: typeof Gpu.layout;
// @ts-expect-error the type of Gpu.wgsl is typeof Gpu.wgsl, not a name of its own
export type Wgsl = Gpu.Wgsl;
// @ts-expect-error the type of Gpu.layout is typeof Gpu.layout, not a name of its own
export type Layout = Gpu.Layout;
check<Equal<typeof Gpu.wgsl, (system: System<unknown>) => string>>();
declare const device: GPUDevice;
const draw = System.render({ shader: { accessors: { tint } } }, () => {});
const code: string = wgsl(draw);
check<Equal<typeof Gpu.layout, (device: GPUDevice) => GPUBindGroupLayout>>();
export const used = [code, layout(device)];

// A render system's accessors name arrays of structs or numbers too, which live in shared memory; never an array of objects.
export const polyline = System.render({ shader: { accessors: { points: trail } } }, () => {});
// @ts-expect-error an array of strings is an object, which the GPU doesn't hold
export const labels = System.render({ shader: { accessors: { label: names } } }, () => {});

// A shader reads arrays of resources too, by name, with no row; any other resource isn't on the GPU.
export const painted = System.render({ shader: { accessors: { points: trail }, resources: { colors: palette } } }, () => {});
// @ts-expect-error a string isn't an array of structs or numbers
export const titled = System.render({ shader: { accessors: { points: trail }, resources: { name: title } } }, () => {});

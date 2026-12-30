// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { webgpu } from "./resource.webgpu.js";
import type { WebgpuSupport } from "./internal/type.webgpu-support.js";

/** Takes whether this browser has WebGPU. */
export const setWebgpu: System<{ readonly webgpu: WebgpuSupport }> = System.create({}, ({ resources }, input: { readonly webgpu: WebgpuSupport }) => {
    resources[webgpu] = input.webgpu;
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { WebgpuSupport } from "./internal/type.webgpu-support.js";

/** Whether this browser has WebGPU, once the page has asked. */
export const webgpu = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [webgpu]: { type: WebgpuSupport; default: "checking" };
    }
}

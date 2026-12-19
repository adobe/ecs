// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Vec4 } from '@adobe/ecs';

/** The colors of a trail from its head to its tail, RGBA from 0 to 1: an array resource, which shaders read by index. */
export const palette = Symbol();

declare module '@adobe/ecs' {
    interface Resources {
        [palette]: { type: readonly Vec4[]; default: [] };
    }
}

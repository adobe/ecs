// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { F32 } from '../../interface/math/index.js';

/** Components of another module than the kernels reading them. */

export const width = Symbol("wasmRequiredTest/width");
export const height = Symbol("wasmRequiredTest/height");
export const tag = Symbol("wasmRequiredTest/tag");

declare module "@adobe/ecs" {
    export interface Components {
        [width]: { type: F32 };
        [height]: { type: F32 };
        [tag]: { type: F32 };
    }
}

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Vec3 } from '@adobe/ecs';

/** Where a comet has been, in pixels, its head first: an array in shared memory, which the GPU holds and draws. */
export const trail = Symbol();

declare module '@adobe/ecs' {
    interface Components {
        [trail]: { type: readonly Vec3[] };
    }
}

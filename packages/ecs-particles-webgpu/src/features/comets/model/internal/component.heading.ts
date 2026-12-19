// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Vec3 } from '@adobe/ecs';

/** How far a comet's head moves each frame, in pixels. */
export const heading = Symbol();

declare module '@adobe/ecs' {
    interface Components {
        [heading]: { type: Vec3 };
    }
}

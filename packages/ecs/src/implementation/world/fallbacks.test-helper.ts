// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype, F32, Vec3 } from "../../index.js";

/** Components, their lists and helpers other modules' kernels use, in `fallbacks.test.ts` and `fallbacks.browser.test.ts`. */

export type Placement = { readonly position: Vec3; readonly scale: F32 };

export const local = Symbol("fallbacksTest/local");
export const base = Symbol("fallbacksTest/base");
export const world = Symbol("fallbacksTest/world");
export const speed = Symbol("fallbacksTest/speed");
export const score = Symbol("fallbacksTest/score");
export const flagged = Symbol("fallbacksTest/flagged");
/** A key other modules name only through this one's lists. */
const hidden = Symbol("fallbacksTest/hidden");
declare module "@adobe/ecs" {
    interface Components {
        [local]: { type: Placement };
        [base]: { type: Placement };
        [world]: { type: Placement; default: { position: [0, 0, 0]; scale: 0 } };
        [speed]: { type: F32; default: 0 };
        [score]: { type: F32 };
        [flagged]: { type: boolean };
        [hidden]: { type: true };
    }
}

export const none: Placement = { position: [1, 2, 3], scale: 4 };

const factorOf = 3;
/** Its defaults read this module's constant, and a parameter before them. */
export const scaled = (value: F32, factor = factorOf, offset = factor * 2): F32 => value * factor + offset;
export const total = ({ position: [x, y = 7], scale = 9 }: { readonly position: readonly [F32, F32?, F32?]; readonly scale?: F32 } = none): F32 => x + y * 10 + scale * 100;

export const chosen = (own: Placement | undefined, other: Placement | undefined = none, scale = own?.scale ?? other.scale): F32 => scale + (own ?? other).position[1];

const Placed = { components: [world, score] } as const;
export const Kinds = { Moving: { components: [...Placed.components, speed, hidden] }, Placed } as const satisfies { readonly [name: string]: { readonly components: Archetype } };

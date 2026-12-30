// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { F32, I32, Vec3 } from "../../index.js";

/** Types and components another module's kernels copy whole, in `whole-values.test.ts`. */

export type Pose = { readonly position: Vec3; readonly scale: F32 };
/** A pose and more, its fields in another order. */
export type Marked = { readonly flags: { readonly on: boolean; readonly count: I32 }; readonly scale: F32; readonly position: Vec3 };

export const marked = Symbol("wholeValuesTest/marked");
export const origin = Symbol("wholeValuesTest/origin");
export const offset = Symbol("wholeValuesTest/offset");
declare module "@adobe/ecs" {
    interface Components {
        [marked]: { type: Marked };
    }
    interface Resources {
        [origin]: { type: Pose; default: { position: [0.5, -3, 2]; scale: 8 } };
        [offset]: { type: Vec3; default: [4, 5, 6] };
    }
}

export const same = (pose: Pose): Pose => pose;
export const element = (vector: Vec3, index: number): F32 => vector[index] ?? -1;
export const less = (low: Vec3, x: F32): F32 => x - low[0];

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System, type Vec3, type Vec4 } from '@adobe/ecs';
import { heading } from './internal/component.heading.js';
import { palette } from './resource.palette.js';
import { trail } from './component.trail.js';

/**
 * Spawns `count` comets over a field `width` by `height` pixels, each with a trail of `length` points at its start,
 * and sets the palette, a white head fading through orange to a dark red tail.
 */
export const spawn: System<{ readonly count: number; readonly length: number; readonly width: number; readonly height: number }> = System.create({
}, ({ commands, resources }, { count, length, width, height }: { readonly count: number; readonly length: number; readonly width: number; readonly height: number }) => {
    const next = random(11);
    for (let i = 0; i < count; i++) {
        const start: Vec3 = [next() * width, next() * height, 0];
        const angle = next() * Math.PI * 2;
        const speed = 1 + next() * 2;
        commands.spawn([trail, heading])({ [trail]: Array.from({ length }, () => start), [heading]: [Math.cos(angle) * speed, Math.sin(angle) * speed, 0] });
    }
    resources[palette] = Array.from({ length: 16 }, (_, k): Vec4 => {
        const fade = 1 - k / 16;
        return [1, Math.max(0, 1 - k / 6), Math.max(0, 1 - k / 3), fade];
    });
});

/** A deterministic sequence in [0, 1), so every mode starts from the same comets. */
const random = (seed: number): (() => number) => {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
};

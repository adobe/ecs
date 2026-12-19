// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System, Vec3 } from '@adobe/ecs';
import { heading } from './internal/component.heading.js';
import { trail } from './component.trail.js';

/** Moves each comet's trail one point along, in place, and its head by its heading: a kernel on the GPU. */
export const advance: System = System.create({
    kernel: "gpu",
    components: { with: [heading, trail] },
}, row => {
    const points = row[trail];
    for (let i = points.length - 1; i > 0; i--) points[i] = [points[i - 1][0], points[i - 1][1], points[i - 1][2]];
    points[0] = Vec3.add(points[0], row[heading]);
});

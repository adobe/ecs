// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from "../interface/entity/entity.js";
import { System } from "../interface/system/system.js";
import type { F32 } from "../interface/math/index.js";
import { Vec3 } from "../interface/math/vec3/index.js";

export const local = Symbol("hierarchy/local");
export const world = Symbol("hierarchy/world");
export const parent = Symbol("hierarchy/parent");
export const leaf = Symbol("hierarchy/leaf");

declare module "@adobe/ecs" {
    export interface Components {
        [local]: { type: number };
        [world]: { type: number };
        [parent]: { type: Entity; reference: "owner" };
        [leaf]: { type: true };
    }
}

const root = [local, world] as const;
const child = [local, world, parent] as const;
const taggedChild = [local, world, parent, leaf] as const;

/** Each row's world value is its parent's plus its own. */
export const propagate = System.create({
    kernel: true,
    components: { with: [local, world] },
    up: { through: parent },
}, (row, { up }) => {
    row[world] = (up === null ? 0 : up[world]) + row[local];
});

/** The same, only for rows whose own or parent's values changed since it last ran. */
export const propagateChanged = System.create({
    kernel: true,
    components: { with: [local, world], changed: [local] },
    up: { through: parent },
}, (row, { up }) => {
    row[world] = (up === null ? 0 : up[world]) + row[local];
});

/** `roots` chains of `depth` rows each. */
export const forest = System.create({
}, ({ commands }, input: { readonly roots: number; readonly depth: number }) => {
    for (let r = 0; r < input.roots; r++) {
        let previous = commands.spawn(root)({ [local]: 1, [world]: 0 });
        for (let d = 1; d < input.depth; d++) previous = commands.spawn(child)({ [local]: 1, [world]: 0, [parent]: previous });
    }
});

const target = { type: "object", properties: { entity: Entity.schema } } as const;

/** Changes one row's own value. */
export const nudge = System.create({ kernel: false, components: { with: [local] } }, (row, _context, input: { readonly entity: Entity }) => {
    if (row.entity === input.entity) row[local] += 1;
});

/** Adds one leaf under a row. */
export const sprout = System.create({}, ({ commands }, input: { readonly entity: Entity }) => {
    commands.spawn(child)({ [local]: 1, [world]: 0, [parent]: input.entity });
});

/** The rows `turnover` spawns leaves under, set by the benchmark. */
export const under: Entity[] = [];
const leaves: Entity[] = [];

/** Despawns the leaves it spawned last time and spawns `count` new ones, one under each of `under`'s first rows; `tagged` puts them in an archetype of their own. */
export const turnover = System.create({
}, ({ commands }, input: { readonly count: number; readonly tagged: boolean }) => {
    for (const entity of leaves.splice(0)) commands.despawn(entity);
    for (let i = 0; i < input.count; i++) {
        leaves.push(input.tagged
            ? commands.spawn(taggedChild)({ [local]: 1, [world]: 0, [parent]: under[i] })
            : commands.spawn(child)({ [local]: 1, [world]: 0, [parent]: under[i] }));
    }
});

/** Moves a row, and the subtree under it, to another parent. */
export const reparent = System.create({
}, ({ commands }, input: { readonly entity: Entity; readonly to: Entity }) => {
    commands.add(input.entity, parent, input.to);
});

export const offset = Symbol("hierarchy/offset");
export const placed = Symbol("hierarchy/placed");

declare module "@adobe/ecs" {
    export interface Components {
        [offset]: { type: F32 };
        [placed]: { type: F32 };
    }
}

const gpuRoot = [offset, placed] as const;
const gpuChild = [offset, placed, parent] as const;

/** `propagate` in 4-byte values, on the GPU. */
export const place = System.create({
    kernel: "gpu",
    components: { with: [offset, placed] },
    up: { through: parent },
}, (row, { up }) => {
    row[placed] = (up === null ? 0 : up[placed]) + row[offset];
});

/** `forest` in 4-byte values. */
export const gpuForest = System.create({
}, ({ commands }, input: { readonly roots: number; readonly depth: number }) => {
    for (let r = 0; r < input.roots; r++) {
        let previous = commands.spawn(gpuRoot)({ [offset]: 1, [placed]: 0 });
        for (let d = 1; d < input.depth; d++) previous = commands.spawn(gpuChild)({ [offset]: 1, [placed]: 0, [parent]: previous });
    }
});

export const own = Symbol("hierarchy/own");
export const composed = Symbol("hierarchy/composed");

type Transform = { readonly position: Vec3; readonly scale: F32 };

declare module "@adobe/ecs" {
    export interface Components {
        [own]: { type: Transform };
        [composed]: { type: Transform };
    }
}

/** Each row's transform in the world: its parent's by its own, or its parent's where it's a group without one. */
export const compose = System.create({
    kernel: true,
    components: { with: [composed], optional: [own] },
    up: { through: parent },
}, (row, { up }) => {
    const transform = row[own];
    if (up === null) {
        if (transform !== undefined) row[composed] = transform;
    }
    else if (transform === undefined) row[composed] = up[composed];
    else row[composed] = { position: Vec3.add(up[composed].position, Vec3.scale(transform.position, up[composed].scale)), scale: up[composed].scale * transform.scale };
});

const identity: Transform = { position: [0, 0, 0], scale: 1 };

/** `forest` of transforms, of which every other row, at each depth and down each chain, is a group without its own. */
export const groupedForest = System.create({
}, ({ commands }, input: { readonly roots: number; readonly depth: number }) => {
    const value: Transform = { position: [1, 2, 3], scale: 1 };
    for (let r = 0; r < input.roots; r++) {
        let previous = r % 2 === 0
            ? commands.spawn([own, composed])({ [own]: value, [composed]: identity })
            : commands.spawn([composed])({ [composed]: identity });
        for (let d = 1; d < input.depth; d++) previous = (r + d) % 2 === 0
            ? commands.spawn([own, composed, parent])({ [own]: value, [composed]: identity, [parent]: previous })
            : commands.spawn([composed, parent])({ [composed]: identity, [parent]: previous });
    }
});

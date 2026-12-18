// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Entity } from '../entity/entity.js';
import type { F32, Vec3 } from '../math/index.js';
import type { ThreadOfComponent } from '../component/value.js';
import type { ThreadOfResource } from '../resource/value.js';
import type { Traits } from '../trait/types.js';
import { System } from './system.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const bodies = Symbol();
const points = Symbol();
const pairs = Symbol();
const flags = Symbol();
const links = Symbol();
const path = Symbol();

type Body = { readonly position: Vec3; readonly mass: F32; readonly resting: boolean };

declare module '@adobe/ecs' {
    export interface Components {
        [bodies]: { type: readonly Body[] };
        [points]: { type: readonly Vec3[] | null };
        [pairs]: { type: readonly (readonly [F32, F32])[] };
        [flags]: { type: readonly boolean[] };
        // A struct holding an entity is an object, as an array of entities is.
        [links]: { type: readonly { readonly to: Entity; readonly weight: F32 }[] };
    }
    export interface Resources {
        [path]: { type: readonly Vec3[]; default: [] };
    }
}

// An array of structs is declared as it's read, read-only, and lives in shared memory, so it has no thread.
check<Equal<Component<typeof bodies>, readonly Body[]>>();
check<Equal<ThreadOfComponent<typeof bodies>, never>>();
check<Equal<ThreadOfComponent<typeof points>, never>>();
check<Equal<ThreadOfComponent<typeof pairs>, never>>();
check<Equal<ThreadOfComponent<typeof flags>, never>>();
check<Equal<ThreadOfResource<typeof path>, never>>();
check<Equal<Traits<typeof bodies>["thread"], never>>();
check<Equal<ThreadOfComponent<typeof links>, "world">>();

// A system reading it sees it read-only, its structs too.
export const reads = System.create({ readonly: true, components: { with: [bodies] } }, row => {
    const first: Vec3 = row[bodies][0].position;
    void first;
    // @ts-expect-error a read array's structs aren't written
    row[bodies][0].mass = 1;
    // @ts-expect-error a read array's elements aren't written
    row[bodies][0] = { position: [0, 0, 0], mass: 1, resting: false };
});

// A system writing it writes its structs' members in place, and elements whole, and replaces it whole from any array of
// them, keeping its length otherwise.
export const writes = System.create({ components: { with: [bodies, points, pairs, flags] } }, (row, { resources }) => {
    const values = row[bodies];
    values[0].mass = 2;
    values[0].position[2] = 0;
    values[0].position = [1, 2, 3];
    values[1] = { position: [0, 0, 0], mass: 1, resting: true };
    values[1].resting = false;
    const position: Vec3 = values[0].position;
    void position;
    const other: readonly Body[] = [];
    row[bodies] = other;
    row[bodies] = [...row[bodies], { position: [0, 0, 1], mass: 1, resting: false }];
    row[pairs][0][1] = 3;
    row[flags][0] = true;
    const points$ = row[points];
    if (points$ !== null) points$[0] = resources[path][0];
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    values.push({ position: [0, 0, 0], mass: 1, resting: false });
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    values.length = 0;
    // @ts-expect-error a struct's tuple keeps its length
    values[0].position.length = 2;
});

export const resources = System.create({}, ({ resources }) => {
    resources[path][0] = [1, 1, 1];
    resources[path][0][1] = 2;
    resources[path] = [[0, 0, 0]];
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { F32, U8 } from '../math/index.js';
import type { ThreadOfComponent } from '../component/value.js';
import type { ThreadOfResource } from '../resource/value.js';
import type { Traits } from '../trait/types.js';
import { System } from './system.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const weights = Symbol();
const levels = Symbol();
const samples = Symbol();
const spectrum = Symbol();
const corner = Symbol();
const friends = Symbol();

declare module '@adobe/ecs' {
    export interface Components {
        [weights]: { type: readonly F32[] };
        [levels]: { type: readonly U8[] | null };
        [samples]: { type: readonly number[] };
        [corner]: { type: readonly [number, number] };
    }
    export interface Resources {
        [spectrum]: { type: readonly F32[]; default: [] };
        [friends]: { type: readonly string[]; default: [] };
    }
}

// An array of numbers is declared as it's read: read-only.
check<Equal<Component<typeof weights>, readonly F32[]>>();
// It lives in shared memory, so it has no thread; an array of anything else is an object, on the world's thread.
check<Equal<ThreadOfComponent<typeof weights>, never>>();
check<Equal<ThreadOfComponent<typeof levels>, never>>();
check<Equal<ThreadOfComponent<typeof samples>, never>>();
check<Equal<ThreadOfResource<typeof spectrum>, never>>();
check<Equal<ThreadOfResource<typeof friends>, "world">>();
// So it takes no `thread`.
check<Equal<Traits<typeof weights>["thread"], never>>();
check<Equal<Traits<typeof spectrum>["thread"], never>>();

// A system reading it sees it read-only.
export const reads = System.create({ readonly: true, components: { with: [weights] } }, row => {
    const total: number = row[weights].reduce((sum, weight) => sum + weight, 0);
    // @ts-expect-error a read array's elements aren't written
    row[weights][0] = total;
});

// A system writing it writes its elements in place, and replaces it whole, from any array of its numbers.
export const writes = System.create({ components: { with: [weights, samples, levels, corner] } }, (row, { resources }) => {
    row[weights][0] = 1;
    row[weights] = [1, 2, 3];
    row[weights] = row[weights].map(weight => weight * 2);
    const other: readonly F32[] = resources[spectrum];
    row[weights] = other;
    const scaled: F32[] = row[weights].map(weight => weight * 2);
    void scaled;
    const levelsOf = row[levels];
    if (levelsOf !== null) levelsOf[0] = 255;
    row[levels] = null;
    for (let i = 0; i < row[samples].length; i++) row[samples][i] = 0;
    // A tuple is a struct, written whole.
    // @ts-expect-error a struct's members aren't written apart
    row[corner][0] = 1;
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    row[weights].push(1);
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    row[weights].length = 0;
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    row[samples].splice(0, 1);
});

export const resources = System.create({}, ({ resources }) => {
    resources[spectrum][0] = 1;
    resources[spectrum] = [1, 2];
    // @ts-expect-error an array keeps its length in a system: it's replaced whole
    resources[spectrum].pop();
});

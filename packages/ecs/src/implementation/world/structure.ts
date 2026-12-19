// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from './archetype.js';
import type { Holders } from './holders.js';
import { keptWithin } from './within.js';
import { noteEdge } from './reclaim.js';

/**
 * A world's structure beyond its archetypes: its `within` declarations, the closure each archetype maps to, and its
 * references, with the holders of each target. Empty until `within` or references are used, and every sync-point step
 * it adds is gated on that.
 */
export type Structure = {
    /** Whether some component is declared within a host, so an archetype's closure can differ from it. */
    within: boolean;
    /** By component id: the host of a component declared within one, or -1. */
    readonly hosts: number[];
    /** By host id: the components declared within it. */
    readonly dependents: number[][];
    /** By component id: 0, or the kind of reference it holds (`owner`, then `weak`). */
    readonly references: number[];
    /** Components holding references. */
    readonly referenceIds: number[];
    /** By reference component id: the components its target holds, as its type's `Entity<C>` says, or undefined. */
    readonly requires: (readonly number[] | undefined)[];
    /** Reference components that require components of their targets. */
    readonly requiringIds: number[];
    /** By reference component id, then archetype id: 1 when the archetype holds what it requires, 2 when not, 0 until known. */
    readonly satisfying: (number[] | undefined)[];
    /**
     * By archetype id: a bit for each of the first 32 of `requiringIds` whose requirement the archetype meets; undefined
     * until known.
     */
    readonly met: (number | undefined)[];
    /** By reference component id: the holders of each target. */
    readonly holders: (Holders | undefined)[];
    /** By archetype id: the archetype id of its closure, or -1 until computed. */
    readonly closures: number[];
};

export const owner = 1;
export const weak = 2;

export const createStructure = (): Structure => ({
    within: false, hosts: [], dependents: [], references: [], referenceIds: [], requires: [], requiringIds: [], satisfying: [], met: [], holders: [], closures: [],
});

/** Whether an entity of `archetype` holds every component the reference component `reference` requires of its target. */
export const satisfies = (structure: Structure, archetype: Archetype, reference: number): boolean => {
    const required = structure.requires[reference];
    if (required === undefined) return true;
    const known = structure.satisfying[reference] ??= [];
    const cached = known[archetype.id] ?? 0;
    if (cached !== 0) return cached === 1;
    let holds = true;
    for (const component of required) {
        if (!archetype.components.includes(component)) {
            holds = false;
            break;
        }
    }
    known[archetype.id] = holds ? 1 : 2;
    return holds;
};

/**
 * The archetype an entity with `archetype`'s components ends up in once components whose host is absent are dropped.
 * Computed once per archetype, at sync points.
 */
export const closureOf = (structure: Structure, archetype: Archetype, archetypeOf: (components: readonly number[], shared: readonly (number | undefined)[]) => Archetype, archetypes: readonly Archetype[]): Archetype => {
    if (archetype.resource || !structure.within) return archetype;
    const cached = structure.closures[archetype.id] ?? -1;
    if (cached >= 0) return archetypes[cached];
    // Shared values are by component id, so those of components kept stay theirs.
    const closed = archetypeOf(keptWithin(archetype.components, structure.hosts), archetype.shared);
    structure.closures[archetype.id] = closed.id;
    noteEdge(structure.closures, archetype.id, undefined, archetype, closed);
    return closed;
};

/**
 * The requirements of `requiringIds` an archetype meets, as `Structure.met` holds them: so a move that loses none of them
 * is two lookups.
 */
export const metBy = (structure: Structure, archetype: Archetype): number => {
    const known = structure.met[archetype.id];
    if (known !== undefined) return known;
    const { requiringIds } = structure;
    let met = 0;
    for (let k = 0; k < requiringIds.length && k < 32; k++) if (satisfies(structure, archetype, requiringIds[k])) met |= 1 << k;
    structure.met[archetype.id] = met;
    return met;
};

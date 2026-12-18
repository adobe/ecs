// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Module } from './module-scope.js';
import type { Unit } from './unit.js';
import type { Value } from './value.js';

export type Local = { readonly value: Value; readonly mutable: boolean };

/**
 * What the compiler proved of a local in a scope: that it's at least 0, and with `array`, that it plus up to `high`
 * is below that array of numbers' length, by `arrayIdentity`. An array keeps its length for the whole row.
 */
export type Fact = { readonly local: number; readonly array: string | null; readonly high: number };

/** The labels `break` and `continue` branch to. */
export type Loop = { readonly exit: number; readonly next: number };

/** A lexical scope. A helper's scope has no parent, so it sees only its parameters and its module's scope, `module`. */
export type Scope = {
    readonly unit: Unit;
    readonly module: Module;
    readonly locals: Map<string, Local>;
    readonly parent: Scope | undefined;
    readonly loop: Loop | undefined;
    readonly helper: boolean;
    readonly facts: Fact[];
};

export const rootScope = (unit: Unit, helper: boolean, module: Module = unit.module): Scope =>
    ({ unit, module, locals: new Map(), parent: undefined, loop: undefined, helper, facts: [] });

export const childScope = (scope: Scope, loop: Loop | undefined = scope.loop): Scope =>
    ({ unit: scope.unit, module: scope.module, locals: new Map(), parent: scope, loop, helper: scope.helper, facts: [] });

/** Whether a scope or one around it proved `local` at least 0, and with `array`, it plus `offset` below that array's length. */
export const proven = (scope: Scope | undefined, local: number, array: string | null, offset = 0): boolean => {
    for (let at = scope; at !== undefined; at = at.parent) {
        if (at.facts.some(fact => fact.local === local && (array === null || (fact.array === array && offset <= fact.high)))) return true;
    }
    return false;
};

export const findLocal = (scope: Scope | undefined, name: string): Local | undefined =>
    scope === undefined ? undefined : scope.locals.get(name) ?? findLocal(scope.parent, name);

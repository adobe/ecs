// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from '../archetype/archetype.js';
import type { Component } from '../component/component.js';

declare const entityBrand: unique symbol;
declare const entityComponents: unique symbol;

/**
 * An entity id, live or not: a branded number; 0 is none. The brand makes entity-valued components and fields visible
 * to types and schemas, and costs nothing at runtime. `Entity<C>` names an entity holding at least every component in
 * `C`; `Entity` is `Entity<[]>`.
 */
export type Entity<C extends Archetype = readonly []> = number & {
    readonly [entityBrand]: true;
    readonly [entityComponents]: [0] extends [1 & C] ? any : (has: C[number]) => void;
};

/** The component keys an `Entity<C>` type requires, or `never` for an untyped `Entity`. */
export type EntityTarget<E> = E extends { readonly [entityComponents]: (has: infer K) => void }
    ? [0] extends [1 & K] ? never : K & Component.Key
    : never;

export * as Entity from './index.js';

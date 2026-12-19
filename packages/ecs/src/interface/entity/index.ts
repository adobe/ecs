// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from '../schema/schema.js';
import type { Entity } from './entity.js';

/** The schema of every entity-typed value. */
export const schema = { type: "integer", format: "entity" } as const satisfies Schema;

/** No entity: index 0 is never one, so zeroed memory and an entity-valued default mean none, and a lookup of it returns null. */
// 0 is the sentinel entity id, valid as the empty value of every Entity<C>.
export const none = 0 as Entity<any>;

/** What an entity-typed value starts at: none. */
export { none as default };

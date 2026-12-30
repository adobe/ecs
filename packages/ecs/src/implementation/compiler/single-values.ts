// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from '../../interface/schema/schema.js';
import { singleValueOf } from '../../interface/registry/schemas.js';
import { codeOf } from './literals.js';

/** A value the build writes where a body reads a resource of one value: what's compared by value, so not a tuple or struct. */
export type Inlined = number | boolean | string | null;

/** The value read of a resource of type `schema`, where its type is one value the build can write in its place; undefined for any other. */
export const inlinedOf = (schema: Schema): Inlined | undefined => {
    const value = singleValueOf(schema)?.value;
    return typeof value === "number" || typeof value === "boolean" || typeof value === "string" || value === null ? value : undefined;
};

/** Why nothing gives resource `name` of type `schema` a value, `verb` saying how something tries; null where its type allows several. */
export const unassignable = (name: string, schema: Schema, verb: "assigns" | "reduces into"): string | null => {
    const single = singleValueOf(schema);
    if (single === null) return null;
    const { value } = single;
    const widened = typeof value === "number" || typeof value === "string" || typeof value === "boolean" ? `, as to \`${typeof value}\`` : "";
    return `${name}'s declared type is one value, ${codeOf(value)}, so nothing ${verb} it: widen its type${widened}, for it to change`;
};

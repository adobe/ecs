// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from '../../interface/schema/schema.js';
import { codeOf } from './literals.js';

/** The one value a schema allows, as a literal type or `null` does; null where it allows others. */
const singleValueOf = (schema: Schema): { readonly value: unknown } | null => {
    if ("const" in schema) return { value: schema.const };
    if ("type" in schema && schema.type === "null") return { value: null };
    if (!("anyOf" in schema)) return null;
    const [first, ...rest] = schema.anyOf.map(singleValueOf);
    return first !== undefined && first !== null && rest.every(other => other !== null && codeOf(other.value) === codeOf(first.value)) ? first : null;
};

/** Why nothing gives resource `name` of type `schema` a value, `verb` saying how something tries; null where its type allows several. */
export const unassignable = (name: string, schema: Schema, verb: "assigns" | "reduces into"): string | null => {
    const single = singleValueOf(schema);
    if (single === null) return null;
    const { value } = single;
    const widened = typeof value === "number" || typeof value === "string" || typeof value === "boolean" ? `, as to \`${typeof value}\`` : "";
    return `${name}'s declared type is one value, ${codeOf(value)}, so nothing ${verb} it: widen its type${widened}, for it to change`;
};

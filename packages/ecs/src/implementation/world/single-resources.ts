// © 2026 Adobe. MIT License. See /LICENSE for details.
import { declarationOf, labelOf } from '../../interface/registry/index.js';
import { isSingleValue, singleValueOf } from '../../interface/registry/schemas.js';
import type { Key } from './state.js';

/** The one value a resource's declared type allows, which builds write where it's read; null where it allows others. */
export const singleTypeOf = (key: Key): { readonly value: unknown } | null => {
    const type = declarationOf(key)?.type;
    return type === undefined ? null : singleValueOf(type);
};

/** Throws for a write of a resource whose type is one value giving it another. */
export const checkSingle = (key: Key, single: unknown, value: unknown): void => {
    if (!isSingleValue(single, value)) throw new Error(`"${labelOf(key)}" is given a value its type doesn't take.`);
};

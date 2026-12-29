// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Expression, Missing } from './ir.js';

/** What tells whether an expression may be missing: the values each local is assigned, and what columns and call values hold. */
export type Known = {
    /** Every value assigned to a local; undefined for one no assignment sets, such as a lookup's result. */
    readonly valuesOf: (local: number) => readonly Expression[] | undefined;
    /** Whether a column's component is one the row may lack. */
    readonly optional: (column: number) => boolean;
    /** Whether the leaves read of resources, shared values and the input are always there, as where registering checks they are numbers. */
    readonly leaves: boolean;
};

/** Whether an expression never gives what `missing` counts as missing, whatever its row; false where that can't be told. */
export const neverMissing = (expression: Expression, missing: Missing, known: Known, seen: ReadonlySet<number> = new Set()): boolean => {
    const never = (item: Expression, within: Known = known): boolean => neverMissing(item, missing, within, seen);
    switch (expression.kind) {
        case "nullish": return expression.value === "null" && missing === "undefined";
        // `true` or `null`.
        case "rowFound": return missing === "undefined";
        case "column": return !known.optional(expression.column);
        case "resource": case "args": case "shared": return known.leaves;
        case "resourceElement": case "element": case "rowLeaf": case "rowEntity": return false;
        case "arrayElement": return !expression.checked;
        case "local": {
            // A value it's assigned from itself is no other than those it's assigned from elsewhere.
            if (seen.has(expression.local)) return true;
            const values = known.valuesOf(expression.local);
            const inner = new Set([...seen, expression.local]);
            return values !== undefined && values.length > 0 && values.every(value => neverMissing(value, missing, known, inner));
        }
        // `||` and `??` give the left only where it isn't missing.
        case "logical": return never(expression.right) && (expression.operator !== "&&" || never(expression.left));
        case "conditional":
            return never(expression.consequent, expression.test.kind === "present" ? { ...known, optional: () => false } : known) && never(expression.alternate);
        case "observe": case "lane": return never(expression.value);
        default: return true;
    }
};

/** Whether an expression is always `true`: the literal, a test of what is never missing, or a local assigned nothing else. */
export const alwaysTrue = (expression: Expression, known: Known, seen: ReadonlySet<number> = new Set()): boolean => {
    switch (expression.kind) {
        case "boolean": return expression.value;
        case "defined": return neverMissing(expression.value, expression.missing, known);
        case "local": {
            if (seen.has(expression.local)) return true;
            const values = known.valuesOf(expression.local);
            const inner = new Set([...seen, expression.local]);
            return values !== undefined && values.length > 0 && values.every(value => alwaysTrue(value, known, inner));
        }
        default: return false;
    }
};

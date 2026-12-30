// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Path } from '../world/kernel.js';
import type { Expression } from './ir.js';
import type { Value } from './value.js';
import { keyIndex, type Unit } from './unit.js';

const column = (unit: Unit, identity: string, description: string): number => {
    const existing = unit.columnIndex.get(identity);
    if (existing !== undefined) return existing;
    unit.columns.push(description);
    unit.columnIndex.set(identity, unit.columns.length - 1);
    return unit.columns.length - 1;
};

/** Records a column of a component the row may lack. */
const noteOptional = (unit: Unit, component: string, index: number): void => {
    if (unit.signature.optional.has(component) && !unit.optionalColumns.has(index)) unit.optionalColumns.set(index, keyIndex(unit, component));
};

/** The column of a scalar leaf of a component. */
export const fieldColumn = (unit: Unit, component: string, path: Path): number => {
    const json = JSON.stringify(path);
    const index = column(unit, `field ${component} ${json}`, `{ kind: "field", component: ${component}, path: ${json} }`);
    noteOptional(unit, component, index);
    return index;
};

/**
 * An optional component's presence column, which an archetype with it gives non-empty and one without empty, so a
 * kernel tells them apart once per call whatever the component's shape.
 */
export const presence = (unit: Unit, component: string): Expression => {
    const index = column(unit, `present ${component}`, `{ kind: "present", component: ${component} }`);
    unit.presences.set(component, index);
    noteOptional(unit, component, index);
    return { kind: "present", column: index };
};

/** An array of numbers' column: each row's array, by the row's index. */
export const arrayColumn = (unit: Unit, component: string): number => column(unit, `array ${component}`, `{ kind: "array", component: ${component} }`);

/** The component an array of numbers' column holds, or undefined for any other column. */
export const arrayComponentOf = (unit: Unit, column: number): string | undefined => {
    for (const [identity, index] of unit.columnIndex) if (index === column && identity.startsWith("array ")) return identity.slice("array ".length);
    return undefined;
};

export const fieldRead = (unit: Unit, component: string, path: Path): Expression => ({ kind: "column", column: fieldColumn(unit, component, path) });

/** A component's changed column, immediately followed by its dense chunk and block columns. */
export const changedColumns = (unit: Unit, component: string): { readonly column: number; readonly chunks: number; readonly blocks: number } => {
    const changed = column(unit, `changed ${component}`, `{ kind: "changed", component: ${component} }`);
    const chunks = column(unit, `chunks ${component}`, `{ kind: "chunks", component: ${component} }`);
    const blocks = column(unit, `blocks ${component}`, `{ kind: "blocks", component: ${component} }`);
    unit.chunks.add(chunks);
    unit.blocks.add(blocks);
    for (const index of [changed, chunks, blocks]) noteOptional(unit, component, index);
    return { column: changed, chunks, blocks };
};

/** A scalar leaf of a component of the row's parent, read through `up`. */
export const upFieldRead = (unit: Unit, component: string, path: Path): Expression => {
    const json = JSON.stringify(path);
    const identity = `${component} ${json}`;
    let column = unit.upColumnIndex.get(identity);
    if (column === undefined) {
        unit.upColumns.push(`{ kind: "field", component: ${component}, path: ${json} }`);
        column = unit.upColumns.length - 1;
        unit.upColumnIndex.set(identity, column);
    }
    return { kind: "upColumn", column };
};

/** A component leaf read, of the row or, through `up`, of its parent. */
export const componentRead = (unit: Unit, value: { readonly component: string; readonly path: Path; readonly up?: true }, path: Path = []): Expression =>
    value.up === true ? upFieldRead(unit, value.component, [...value.path, ...path]) : fieldRead(unit, value.component, [...value.path, ...path]);

export const entityRead = (unit: Unit): Expression => ({ kind: "column", column: column(unit, "entity", `{ kind: "entity" }`) });

/** Whether the body reads or writes fields of a component's value at its path, of the row's or, through `up`, its parent's. */
export const hasFields = (unit: Unit, value: Value): boolean => {
    if (value.kind !== "component") return false;
    const prefix = value.up === true ? `${value.component} ` : `field ${value.component} `;
    const inside = `${JSON.stringify(value.path).slice(0, -1)}${value.path.length === 0 ? "" : ","}`;
    return [...(value.up === true ? unit.upColumnIndex : unit.columnIndex).keys()].some(identity => identity.startsWith(`${prefix}${inside}`) && identity !== `${prefix}[]`);
};

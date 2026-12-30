// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Path } from '../world/kernel.js';
import { arrayItemsOf, layoutOf, type Layout, type LinearLayout } from '../../interface/registry/layout.js';
import type { Schema } from '../../interface/schema/schema.js';
import { arrayComponentOf } from './columns.js';
import type { ArraySource, Expression } from './ir.js';
import type { Lists } from './lists.js';
import type { Snapshot } from './snapshot.js';
import type { Unit } from './unit.js';
import type { Value } from './value.js';

/** What a value is, by its type: a number or boolean, a tuple or a struct; or unknown, where the build can't tell. */
export type Shape =
    | { readonly kind: "leaf" }
    | { readonly kind: "unknown" }
    | { readonly kind: "tuple"; readonly items: readonly Shape[] }
    | { readonly kind: "struct"; readonly fields: readonly (readonly [string, Shape])[] };

const leaf: Shape = { kind: "leaf" };
export const unknown: Shape = { kind: "unknown" };

/** Whether a shape is a tuple's or a struct's. */
export const isWhole = (shape: Shape): shape is Extract<Shape, { readonly kind: "tuple" | "struct" }> => shape.kind === "tuple" || shape.kind === "struct";

/** What a shape has at `path`: null where it has nothing there. */
export const shapeAt = (shape: Shape, path: Path): Shape | null => {
    let at: Shape | undefined = shape;
    for (const name of path) {
        if (at.kind === "unknown") return at;
        at = at.kind === "tuple" ? (typeof name === "number" ? at.items[name] : undefined) : at.kind === "struct" ? at.fields.find(([field]) => field === name)?.[1] : undefined;
        if (at === undefined) return null;
    }
    return at;
};

/** The paths of a shape's leaves, and of what in it is unknown. */
export const pathsOf = (shape: Shape, prefix: Path = []): readonly Path[] => shape.kind === "tuple" ? shape.items.flatMap((item, index) => pathsOf(item, [...prefix, index]))
    : shape.kind === "struct" ? shape.fields.flatMap(([name, field]) => pathsOf(field, [...prefix, name]))
    : [prefix];

/** The paths of the tuples and structs in a shape, its own among them. */
export const wholesOf = (shape: Shape, prefix: Path = []): readonly Path[] => shape.kind === "tuple" ? [prefix, ...shape.items.flatMap((item, index) => wholesOf(item, [...prefix, index]))]
    : shape.kind === "struct" ? [prefix, ...shape.fields.flatMap(([name, field]) => wholesOf(field, [...prefix, name]))]
    : [];

/** The shape of leaves at these paths, in their order. */
const fromPaths = (paths: readonly Path[]): Shape => {
    if (paths.some(path => path.length === 0)) return leaf;
    const names = [...new Set(paths.map(path => path[0]))];
    const inside = (name: number | string | undefined): Shape => fromPaths(paths.filter(path => path[0] === name).map(path => path.slice(1)));
    return names.every(name => typeof name === "number") ? { kind: "tuple", items: names.map(inside) } : { kind: "struct", fields: names.map(name => [String(name), inside(name)]) };
};

const layouts = new WeakMap<Schema, Layout | string>();
const linearShapes = new WeakMap<LinearLayout, Shape>();

/** A type's layout, as the world lays it out; or why it can't. */
export const layoutFor = (schema: Schema): Layout | string => {
    let layout = layouts.get(schema);
    if (layout === undefined) {
        try {
            layout = layoutOf(schema);
        } catch (error) {
            layout = error instanceof Error ? error.message : String(error);
        }
        layouts.set(schema, layout);
    }
    return layout;
};

/** The layout of the component or resource a kernel names, as the world lays it out, or why it can't; undefined for one the build can't read. */
export const layoutOfKey = (lists: Lists, name: string): Layout | string | undefined => {
    const schema = lists.schema(name);
    return schema !== undefined ? layoutFor(schema) : lists.object(name) ? layoutOf(undefined) : undefined;
};

const linearShape = (layout: LinearLayout): Shape => {
    // A typed array's elements are read by index, so it has no leaves of its own.
    if (layout.array !== undefined || layout.leaves.length === 0) return unknown;
    let shape = linearShapes.get(layout);
    if (shape === undefined) linearShapes.set(layout, shape = fromPaths(layout.leaves.map(item => item.path)));
    return shape;
};

/** The shape of a component's or resource's value, by the name the kernel's module gives its key. */
export const shapeOfKey = (unit: Unit, name: string): Shape => {
    const schema = unit.lists.schema(name);
    const layout = schema === undefined ? undefined : layoutFor(schema);
    return layout === undefined || typeof layout === "string" || layout.kind !== "linear" ? unknown : linearShape(layout);
};

/** The shape of an array of structs' elements. */
export const shapeOfItems = (unit: Unit, array: ArraySource): Shape => {
    const name = array.kind === "column" ? arrayComponentOf(unit, array.column) : unit.signature.resources[array.index];
    const schema = name === undefined ? undefined : unit.lists.schema(name);
    const items = schema === undefined ? null : arrayItemsOf(schema);
    return items === null ? unknown : linearShape(items);
};

/** The shape of a plain value: a resource's, a shared component's or a lookup's, at a static path in it. */
const shapeOfExpression = (unit: Unit, expression: Expression): Shape => {
    switch (expression.kind) {
        case "resource": return shapeAt(shapeOfKey(unit, unit.signature.resources[expression.index] ?? ""), expression.path) ?? unknown;
        case "shared": return shapeAt(shapeOfKey(unit, unit.signature.shared[expression.index] ?? ""), expression.path) ?? unknown;
        case "local": return unit.localShapes.get(expression.local) ?? unknown;
        case "element": {
            const { object, index } = expression;
            if (index.kind !== "number" && index.kind !== "string") return unknown;
            const lookup = object.kind === "local" ? unit.signature.lookups[unit.found.get(object.local) ?? -1] : undefined;
            if (lookup === undefined) return shapeAt(shapeOfExpression(unit, object), [index.value]) ?? unknown;
            const name = index.kind === "number" ? lookup.read[index.value] : undefined;
            return name === undefined ? unknown : shapeOfKey(unit, name);
        }
        default: return unknown;
    }
};

/** The snapshots whose shapes are being found: one assigned from itself is of the shape of what else it's given. */
const finding = new Set<Snapshot>();

const shapeOfSnapshot = (snapshot: Snapshot, path: Path): Shape => {
    if (finding.has(snapshot)) return unknown;
    finding.add(snapshot);
    try {
        for (const source of [snapshot.bound, ...snapshot.assigned]) {
            const shape = source.shape(path);
            if (shape.kind !== "unknown") return shape;
        }
        return unknown;
    } finally {
        finding.delete(snapshot);
    }
};

/** A value's shape, by the types of what it's read from. */
export const shapeOf = (unit: Unit, value: Value): Shape => {
    switch (value.kind) {
        case "scalar": return value.expression.kind === "nullish" ? unknown : leaf;
        case "tuple": return { kind: "tuple", items: value.items.map(item => shapeOf(unit, item)) };
        case "struct": return { kind: "struct", fields: value.fields.map(([name, field]) => [name, shapeOf(unit, field)]) };
        case "component": return shapeAt(shapeOfKey(unit, value.component), value.path) ?? unknown;
        case "snapshot": return shapeOfSnapshot(value.snapshot, value.path);
        case "dynamic": return shapeOfExpression(unit, value.expression);
        case "rowRead": return shapeAt(shapeOfKey(unit, unit.signature.lookups[value.lookup]?.read[value.read] ?? ""), value.path) ?? unknown;
        case "arrayItem": return shapeAt(shapeOfItems(unit, value.array), value.path) ?? unknown;
        default: return unknown;
    }
};

/** A component that isn't stored in linear memory, which kernels neither read nor write, and what it is; null for any other. */
export const unstored = (unit: Unit, component: string): string | null => {
    const schema = unit.lists.schema(component);
    const layout = schema === undefined ? undefined : layoutFor(schema);
    if (layout === undefined || typeof layout === "string" || layout.kind === "linear") return null;
    return `${component}, ${layout.kind === "string" ? "a string, which kernels don't read yet" : layout.kind === "array" ? "an array of numbers, which kernels don't read yet" : "which isn't stored in linear memory"}`;
};

/**
 * Why a kernel can't read what a component has at `path`, by its type, as registering the kernel finds it can't; null
 * where it can, or the build can't read its type.
 */
export const unreadable = (unit: Unit, component: string, path: Path): string | null => {
    const schema = unit.lists.schema(component);
    const layout = schema === undefined ? undefined : layoutFor(schema);
    if (layout === undefined) return null;
    if (typeof layout === "string") return layout;
    if (layout.kind !== "linear") return `it reads ${unstored(unit, component) ?? component}`;
    const at = shapeAt(linearShape(layout), path);
    if (at === null) return `${component} has no [${path.join(", ")}] a kernel reads: index its fields, or a tuple by its literal elements`;
    return isWhole(at) ? wholeMessage : null;
};

export const wholeMessage = "a tuple or struct is used here as a number or boolean: use its fields";

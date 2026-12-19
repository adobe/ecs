// © 2026 Adobe. MIT License. See /LICENSE for details.
import { layoutOf, type Layout, type Leaf } from '../registry/layout.js';
import { declarationOf } from '../registry/index.js';
import type { Shader } from '../system/render.js';
import { labelOf } from '../registry/names.js';

/** A WGSL function reading one component of a row from the GPU copy of a render system's table. */
export type Accessor = { readonly name: string; readonly component: symbol; readonly code: string; readonly resource?: true };

const typeOf = (leaf: Leaf): string | null => {
    if (leaf.scalar === "boolean") return leaf.view === "u32" ? "bool" : null;
    return leaf.view === "f32" || leaf.view === "u32" || leaf.view === "i32" ? leaf.view : null;
};

const readOf = (leaf: Leaf, word: string): string => {
    const element = `ecs_heap[${word}]`;
    switch (leaf.scalar) {
        case "boolean": return `(${element} != 0u)`;
        case "f32": return `bitcast<f32>(${element})`;
        case "i32": return `bitcast<i32>(${element})`;
        default: return element;
    }
};

/** The WGSL type of an array element's leaf, which its layout holds in any of its views but f64; null for an f64. */
const elementTypeOf = (leaf: Leaf): string | null =>
    leaf.scalar === "boolean" ? "bool" : leaf.view === "f32" ? "f32" : leaf.view === "f64" ? null : leaf.view === "u32" || leaf.view === "u8" || leaf.view === "u16" ? "u32" : "i32";

/**
 * A leaf of element `index` of the array whose elements start at word `elements`, as WGSL: a 4-byte one its word, a
 * narrower one its bits of its word, sign-extended for a signed integer.
 */
const elementLeafOf = (leaf: Leaf, stride: number, elements: string): string => {
    const bytes = leaf.view === "u8" || leaf.view === "i8" ? 1 : leaf.view === "u16" || leaf.view === "i16" ? 2 : 4;
    let word: string;
    let shift: string;
    if (stride % 4 === 0) {
        const words = leaf.offset >> 2;
        word = `ecs_heap[${elements}${words === 0 ? "" : ` + ${words}u`}]`;
        shift = (leaf.offset & 3) === 0 ? "" : `${(leaf.offset & 3) * 8}u`;
    }
    else {
        const byte = `${stride === 1 ? "index" : `index * ${stride}u`}${leaf.offset === 0 ? "" : ` + ${leaf.offset}u`}`;
        word = `ecs_heap[${elements} + (${byte === "index" ? byte : `(${byte})`} >> 2u)]`;
        shift = `((${byte === "index" ? byte : `(${byte})`} & 3u) * 8u)`;
    }
    if (bytes === 4) return readOf(leaf, word.slice("ecs_heap[".length, -1));
    const shifted = shift === "" ? word : `(${word} >> ${shift})`;
    const mask = bytes === 1 ? "0xFFu" : "0xFFFFu";
    if (leaf.scalar === "boolean") return `((${shifted} & ${mask}) != 0u)`;
    if (leaf.view === "u8" || leaf.view === "u16") return `${shifted} & ${mask}`;
    const bits = bytes === 1 ? 24 : 16;
    return `(bitcast<i32>(${shift === "" ? word : shifted} << ${bits}u) >> ${bits}u)`;
};

/**
 * The WGSL functions of an array accessor: `name_length(row)`, the length of a row's array, and the element at an
 * index, `name(row, index)` for a scalar or a tuple of two to four, or `name_member(row, index)` per member of a
 * struct, each a scalar or such a tuple. `array` is the WGSL of a row's array's word address: its length, then its
 * elements, as the CPU lays them out. A string is why it can't be read.
 */
const arrayAccessor = (name: string, component: string, layout: Extract<Layout, { readonly kind: "array" }>, array: string, row = true): string => {
    const parameters = row ? "row: u32, index: u32" : "index: u32";
    const { leaves, stride } = layout.items;
    if (leaves.some(leaf => elementTypeOf(leaf) === null)) return `"${component}"'s elements are 8-byte numbers, which WGSL has no type for: declare them F32 or another 4-byte or narrower type`;
    const aligned = stride % 4 === 0;
    /** A function reading `group`, leaves at their paths below `prefix`: a scalar, or a tuple of two to four of one type. */
    const reader = (fn: string, group: readonly Leaf[], depth: number): string | null => {
        const types = group.map(elementTypeOf);
        const [first] = group;
        const scalar = group.length === 1 && first !== undefined && first.path.length === depth;
        const tuple = group.length >= 2 && group.length <= 4 && group.every((leaf, i) => leaf.path.length === depth + 1 && leaf.path[depth] === i && types[i] === types[0]);
        if (!scalar && !tuple) return null;
        const elements = aligned ? "ecs_at" : "ecs_base";
        const start = aligned ? `let ecs_at = ${array} + 1u + ${stride === 4 ? "index" : `index * ${stride / 4}u`}; ` : `let ecs_base = ${array} + 1u; `;
        const items = group.map(leaf => elementLeafOf(leaf, stride, elements));
        const type = scalar ? types[0] : `vec${group.length}<${types[0]}>`;
        return `fn ${fn}(${parameters}) -> ${type} { ${start}return ${scalar ? items[0] : `${type}(${items.join(", ")})`}; }`;
    };
    const length = `fn ${name}_length(${row ? "row: u32" : ""}) -> u32 { return ecs_heap[${array}]; }`;
    const whole = reader(name, leaves, 0);
    if (whole !== null) return `${length}\n${whole}`;
    const members = [...new Set(leaves.map(leaf => leaf.path[0]))];
    const functions: string[] = [];
    for (const member of members) {
        if (typeof member !== "string" || !/^[A-Za-z0-9_]+$/.test(member)) return `"${component}"'s elements' member "${String(member)}" isn't usable in a WGSL function name`;
        const read = reader(`${name}_${member}`, leaves.filter(leaf => leaf.path[0] === member), 1);
        if (read === null) return `"${component}"'s elements' member "${member}" isn't a scalar or a tuple of two to four scalars of one type`;
        functions.push(read);
    }
    return [length, ...functions].join("\n");
};

/** WGSL keywords and reserved words an accessor can't be named. */
const reserved = new Set(("alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop override requires return struct switch true var while "
    + "NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield").split(" "));

/**
 * Accessors for a render system's shader, in `accessors` order, or the reason one can't be read on the GPU: scalars
 * and tuples of two to four scalars of one type, laid out in 4-byte words. An `ordered` system's accessors take a
 * row's position in its order, which `ecs_address` resolves to a table's column.
 */
export const accessorsOf = (shader: Shader, ordered = false): readonly Accessor[] | string => {
    const accessors: Accessor[] = [];
    const entries = Object.entries(shader.accessors);
    const resources = Object.entries(shader.resources ?? {});
    // A table record is a row count, then a word address per accessor, a resource's after the components'.
    if (entries.length + resources.length > 63) return "it names more than 63 accessors";
    for (const [column, [name, key]] of entries.entries()) {
        const component = labelOf(key);
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name.startsWith("ecs_") || reserved.has(name)) return `"${name}" isn't usable as a WGSL function name`;
        const declaration = declarationOf(key);
        if (declaration === undefined) return `"${component}" has no registered schema`;
        if (declaration.shared === true) return `"${component}" is shared, so it has no column: its value is its archetype's`;
        const layout = layoutOf(declaration.type);
        if (layout.kind === "array") {
            const array = ordered ? `ecs_heap[ecs_address(row, ${column}u, 1u)]` : `ecs_heap[ecs_table.ecs_${name} + row]`;
            const code = arrayAccessor(name, component, layout, array);
            if (code.startsWith("\"")) return code;
            accessors.push({ name, component: key, code });
            continue;
        }
        if (layout.kind !== "linear") return `"${component}" isn't stored in linear memory`;
        const { leaves, stride } = layout;
        const types = leaves.map(typeOf);
        if (stride % 4 !== 0 || leaves.some(leaf => leaf.offset % 4 !== 0) || types.some(type => type === null)) {
            return `"${component}" isn't laid out in 4-byte words of f32, i32, u32 or booleans; give it a "storage" or "vertex" layout or 4-byte scalars`;
        }
        const words = stride / 4;
        const word = ordered
            ? (leaf: Leaf): string => `ecs_base + ${leaf.offset / 4}u`
            : (leaf: Leaf): string => `ecs_table.ecs_${name} + row * ${words}u + ${leaf.offset / 4}u`;
        const base = ordered ? `let ecs_base = ecs_address(row, ${column}u, ${words}u); ` : "";
        const [first] = leaves;
        if (leaves.length === 1 && first.path.length === 0) {
            accessors.push({ name, component: key, code: `fn ${name}(row: u32) -> ${types[0]} { ${base}return ${readOf(first, word(first))}; }` });
            continue;
        }
        const tuple = leaves.length >= 2 && leaves.length <= 4 && leaves.every((leaf, i) => leaf.path.length === 1 && leaf.path[0] === i && types[i] === types[0]);
        if (!tuple) return `"${component}" isn't a scalar or a tuple of two to four scalars of one type`;
        const items = leaves.map(leaf => readOf(leaf, word(leaf))).join(", ");
        accessors.push({ name, component: key, code: `fn ${name}(row: u32) -> vec${leaves.length}<${types[0]}> { ${base}return vec${leaves.length}<${types[0]}>(${items}); }` });
    }
    for (const [name, key] of resources) {
        const resource = labelOf(key);
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name.startsWith("ecs_") || reserved.has(name)) return `"${name}" isn't usable as a WGSL function name`;
        const declaration = declarationOf(key);
        if (declaration === undefined) return `"${resource}" has no registered schema`;
        const layout = layoutOf(declaration.type);
        if (layout.kind !== "array") return `"${resource}" isn't an array of structs or numbers`;
        // The table record's word for it is the word holding its array's address.
        const code = arrayAccessor(name, resource, layout, `ecs_heap[ecs_table.ecs_${name}]`, false);
        if (code.startsWith("\"")) return code;
        accessors.push({ name, component: key, code, resource: true });
    }
    // An array's accessor names functions of its own, `name_length` among them, which no other may name too.
    const functions = accessors.flatMap(accessor => [...accessor.code.matchAll(/fn (\w+)\(/g)].map(match => match[1]));
    const twice = functions.find((fn, k) => functions.indexOf(fn) !== k);
    if (twice !== undefined) return `two accessors name the function "${twice}"`;
    return accessors;
};

/** The WGSL declarations of a render system's bind group and accessors. */
export const declarationsOf = (group: number, accessors: readonly Accessor[], ordered = false): string => [
    `@group(${group}) @binding(0) var<storage, read> ecs_heap: array<u32>;`,
    ordered
        ? `struct EcsTable { ecs_rows: u32, ecs_order: u32, ecs_tables: u32, ecs_shift: u32${accessors.filter(accessor => accessor.resource === true).map(accessor => `, ecs_${accessor.name}: u32`).join("")} }`
        : `struct EcsTable { ecs_rows: u32, ${accessors.map(accessor => `ecs_${accessor.name}: u32`).join(", ")} }`,
    `@group(${group}) @binding(1) var<uniform> ecs_table: EcsTable;`,
    `fn ecs_count() -> u32 { return ecs_table.ecs_rows; }`,
    ...ordered ? [orderedAddress(accessors.filter(accessor => accessor.resource !== true).length)] : [],
    ...accessors.map(accessor => accessor.code),
    "",
].join("\n");

/**
 * The word address of a column's value at a position of an ordered system's order. The order block holds, by position,
 * a table's slot above `ecs_shift` bits and its row below them; the tables block holds, by slot, a word address per
 * accessor.
 */
const orderedAddress = (columns: number): string =>
    "fn ecs_address(row: u32, column: u32, words: u32) -> u32 { let ecs_entry = ecs_heap[ecs_table.ecs_order + row]; "
    + `return ecs_heap[ecs_table.ecs_tables + (ecs_entry >> ecs_table.ecs_shift) * ${columns}u + column] + (ecs_entry & ((1u << ecs_table.ecs_shift) - 1u)) * words; }`;

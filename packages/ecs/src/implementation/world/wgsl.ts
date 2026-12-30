// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expressionKey } from './expression-key.js';
import { isNarrow, type View } from '../../interface/registry/layout.js';
import { laneCount } from './intrinsics.js';
import type { Program } from './kernel.js';
import { maximumWorkgroups, workgroupSize } from './workgroups.js';
import { scalarOfExpression, type WasmColumn, type WasmScalar } from './wasm-runtime.js';
import type { WasmArray } from './wasm.js';

export { maximumWorkgroups, workgroupSize };

type Expression = Program.Expression;
type Statement = Program.Statement;

/**
 * A kernel as a WGSL compute shader over the GPU copy of the arena. Numbers are f32, and integer reads and bitwise
 * results stay i32 or u32: results are not bit-exact with JS. Each dispatch reads a parameter record of `u32` words: the row count, then each column's word address in
 * this archetype, then the scalars as f32 bits.
 */
export type WgslKernel = {
    readonly code: string;
    /** Which resource and args leaves follow the column addresses, as in `WasmKernel.scalars`. */
    readonly scalars: readonly WasmScalar[];
};

/**
 * A local's WGSL identifier: its JS name with characters WGSL doesn't allow replaced. JS names end in `_<unique number>`,
 * so they stay unique and never collide with WGSL keywords or the shader's other names.
 */
const identifier = (name: string): string => {
    const safe = name.replace(/[^A-Za-z0-9_]/g, "_");
    return safe.startsWith("_") ? `v${safe}` : safe;
};

/** A WGSL value type's element type. */
const elementKind = (type: Program.ValueType): "f32" | "i32" | "u32" =>
    type === "i32" || type.endsWith("i") ? "i32" : type === "u32" || type.endsWith("u") ? "u32" : "f32";

/** A lane of a value: the value itself, a vector component, or a matrix element by column and row. */
const laneOf = (variable: string, type: Program.ValueType, lane: number): string =>
    type === "mat4x4f" ? `${variable}[${lane >> 2}][${lane & 3}]` : laneCount(type) === 1 ? variable : `${variable}.${"xyzw"[lane]}`;

type Region = Extract<Statement, { kind: "intrinsic" }>;

/** Locals an expression reads. A lane reads its region's result, not its value. */
const localsIn = (expression: Expression, into: Set<number>): void => {
    switch (expression.kind) {
        case "local": into.add(expression.local); return;
        case "unary": localsIn(expression.operand, into); return;
        case "binary": case "logical": localsIn(expression.left, into); localsIn(expression.right, into); return;
        case "conditional": for (const item of [expression.test, expression.consequent, expression.alternate]) localsIn(item, into); return;
        case "math": for (const item of expression.arguments) localsIn(item, into); return;
        case "arrayElement": case "resourceElement": localsIn(expression.element, into); return;
        default: return;
    }
};

/** Locals the shader uses: those intrinsic bodies alone use aren't emitted. */
const usedLocals = (body: readonly Statement[], into: Set<number> = new Set()): Set<number> => {
    for (const statement of body) {
        switch (statement.kind) {
            case "set": into.add(statement.local); localsIn(statement.value, into); break;
            case "store": localsIn(statement.value, into); break;
            case "if": localsIn(statement.test, into); usedLocals(statement.consequent, into); usedLocals(statement.alternate, into); break;
            case "intrinsic": for (const lanes of statement.operands) for (const lane of lanes) localsIn(lane, into); break;
            case "block": case "loop": usedLocals(statement.body, into); break;
            case "branchIf": localsIn(statement.test, into); break;
            case "arrayStore": case "resourceStore": localsIn(statement.element, into); localsIn(statement.value, into); break;
            default: break;
        }
    }
    return into;
};

const regionsOf = (body: readonly Statement[]): Region[] => body.flatMap(statement =>
    statement.kind === "intrinsic" ? [statement] : statement.kind === "if" ? [...regionsOf(statement.consequent), ...regionsOf(statement.alternate)]
    : statement.kind === "block" || statement.kind === "loop" ? regionsOf(statement.body) : []);

/** The view of each typed array's elements. */
const viewOfArray: { readonly [name: string]: View } = {
    Float32Array: "f32", Float64Array: "f64", Int32Array: "i32", Uint32Array: "u32", Int8Array: "i8", Uint8Array: "u8", Uint8ClampedArray: "u8", Int16Array: "i16", Uint16Array: "u16",
};

/** Thrown to end generation with the reason a kernel can't run on the GPU. */
type Unsupported = { readonly unsupported: string };
const fail = (reason: string): never => {
    const unsupported: Unsupported = { unsupported: reason };
    throw unsupported;
};
const isUnsupported = (error: unknown): error is Unsupported =>
    typeof error === "object" && error !== null && "unsupported" in error && typeof error.unsupported === "string";

/**
 * An emitted value and its WGSL type. Integer column reads and bitwise results stay `i32` or `u32`, so integer chains
 * keep every bit; arithmetic converts to f32. `literal` keeps a number literal's exact value for integer use, and
 * `within` tests an integer array element's index: where it isn't one, the element is 0 as an integer and NaN as a number.
 */
type Kind = "f32" | "bool" | "i32" | "u32";
type Value = { readonly code: string; readonly type: Kind; readonly literal?: number; readonly within?: string };

const f32 = (code: string): Value => ({ code, type: "f32" });
const bool = (code: string): Value => ({ code, type: "bool" });
const i32 = (code: string): Value => ({ code, type: "i32" });
const u32 = (code: string): Value => ({ code, type: "u32" });

/** JS `Number(value)`. */
const asNumber = (value: Value): string => {
    if (value.within !== undefined) return `select(bitcast<f32>(nanBits), ${asNumber({ code: value.code, type: value.type })}, ${value.within})`;
    switch (value.type) {
        case "f32": return value.code;
        case "bool": return `select(0.0, 1.0, ${value.code})`;
        default: return `f32(${value.code})`;
    }
};

/** JS truthiness; for NaN, WGSL leaves it indeterminate. */
const asBool = (value: Value): string => {
    switch (value.type) {
        case "bool": return value.code;
        case "f32": return `(${value.code} != 0.0)`;
        case "i32": return `(${value.code} != 0i)`;
        case "u32": return `(${value.code} != 0u)`;
    }
};

/** JS `ToUint32`, as bits. */
const asUint = (value: Value): string => {
    if (value.literal !== undefined && Number.isFinite(value.literal)) return `${value.literal >>> 0}u`;
    switch (value.type) {
        case "u32": return value.code;
        case "i32": return `bitcast<u32>(${value.code})`;
        case "bool": return `select(0u, 1u, ${value.code})`;
        case "f32": return `toUint32(${value.code})`;
    }
};

/** JS `ToInt32`. */
const asInt = (value: Value): string => value.type === "i32" ? value.code : `bitcast<i32>(${asUint(value)})`;

const literal = (value: number): string => {
    // Constant expressions can't be NaN or infinite, so these come from private variables.
    if (Number.isNaN(value)) return "bitcast<f32>(nanBits)";
    if (Math.abs(value) > 3.4028234663852886e38) return value > 0 ? "bitcast<f32>(infinityBits)" : "(-bitcast<f32>(infinityBits))";
    // Below f32's smallest normal: flush rather than fail as an unrepresentable literal.
    if (value !== 0 && Math.abs(value) < 1.1754943508222875e-38) return "0.0";
    const text = Number.isInteger(value) && Math.abs(value) < 2 ** 53 ? value.toFixed(1) : value.toExponential();
    return value < 0 ? `(${text}f)` : `${text}f`;
};

/** `Math` functions with a WGSL equivalent, by argument count. */
const unaryMath: { readonly [name: string]: string } = {
    abs: "abs", sqrt: "sqrt", floor: "floor", ceil: "ceil", trunc: "trunc", sin: "sin", cos: "cos", tan: "tan",
    asin: "asin", acos: "acos", atan: "atan", sinh: "sinh", cosh: "cosh", tanh: "tanh", asinh: "asinh", acosh: "acosh",
    atanh: "atanh", exp: "exp", log: "log",
    log2: "log2", sign: "sign", fround: "",
};

/**
 * JS semantics where WGSL's differ for finite values. Where they differ only for NaN or infinite inputs or results,
 * WGSL leaves the result indeterminate and its own operation is used.
 */
const helpers = `
var<private> nanBits: u32 = 0x7fc00000u;
var<private> infinityBits: u32 = 0x7f800000u;
fn toUint32(x: f32) -> u32 {
    let t = abs(trunc(x));
    let wrapped = u32(t - 4294967296.0 * floor(t / 4294967296.0));
    return select(wrapped, 0u - wrapped, x < 0.0);
}
fn power(a: f32, b: f32) -> f32 {
    if (b == 0.0) { return 1.0; }
    if (a >= 0.0) { return pow(a, b); }
    let magnitude = pow(-a, b);
    return select(magnitude, -magnitude, fract(b * 0.5) != 0.0);
}
fn roundHalfUp(x: f32) -> f32 { let down = floor(x); return select(down, down + 1.0, x - down >= 0.5); }
`;

/** How a scalar parameter is written into a dispatch's record, and read there: f32 bits, an integer's or a boolean's. */
export type ScalarKind = "f32" | "i32" | "u32" | "bool" | "f64";

/**
 * A typed array element's word as a number: each element of an array of 1- or 2-byte elements is a word of its own on
 * the GPU, holding the element's low bits, as of 4-byte ones.
 */
const elementValue: { readonly [name: string]: (word: string) => string } = {
    Uint8Array: word => `f32(${word} & 0xFFu)`,
    Uint8ClampedArray: word => `f32(${word} & 0xFFu)`,
    Int8Array: word => `f32((bitcast<i32>(${word}) << 24u) >> 24u)`,
    Uint16Array: word => `f32(${word} & 0xFFFFu)`,
    Int16Array: word => `f32((bitcast<i32>(${word}) << 16u) >> 16u)`,
    Uint32Array: word => `f32(${word})`,
    Int32Array: word => `f32(bitcast<i32>(${word}))`,
    Float32Array: word => `bitcast<f32>(${word})`,
};

/** The integer type of a typed array's elements that f32 can't hold exactly. */
const integerElement: { readonly [name: string]: "i32" | "u32" } = { Uint32Array: "u32", Int32Array: "i32" };

/**
 * Generates a compute shader for a kernel program, or the reason it can't run on the GPU: lookups, loops, f64 or
 * entity columns, byte stores, or elements of a typed array of 8-byte elements.
 */
export const generateWgsl = (
    program: Program,
    columns: readonly WasmColumn[],
    scalarTypes: (scalar: WasmScalar) => unknown,
    upColumns: readonly WasmColumn[] = [],
    scalarKinds: (scalar: WasmScalar) => ScalarKind = () => "f32",
    /** By resource, the typed array it is, whose elements its record's `address` and `length` scalars locate in the heap. */
    arrays: (resource: number) => WasmArray | null = () => null,
): WgslKernel | string => {
    /**
     * Reading `up`, a dispatch's record has, after the columns, the word addresses of its rows and their parents' rows,
     * whether they have a parent, and each parent column's address; the scalars follow.
     */
    const upMode = program.up === true;
    const upWords = upMode ? 3 + upColumns.length : 0;
    const upWord = (index: number): string => `parameters[${1 + columns.length + index}]`;
    if ((program.reductions?.length ?? 0) > 0) return "it uses reductions";
    const scalars: WasmScalar[] = [];
    const scalarIndex = new Map<string, number>();
    const scalarOf = (scalar: WasmScalar): number => {
        const key = expressionKey(scalar);
        let index = scalarIndex.get(key);
        if (index === undefined) {
            if (scalarTypes(scalar) === null) return fail("a resource or argument value isn't a number or boolean");
            index = scalars.length;
            scalars.push(scalar);
            scalarIndex.set(key, index);
        }
        return index;
    };
    /** The parameter word holding column `k`'s word address. */
    const base = (column: number): string => `parameters[${1 + column}]`;
    /** Word index of a 4-byte aligned element of column `k` in the current row. */
    const word = (column: number): string => {
        const { stride, offset } = columns[column];
        if (stride % 4 !== 0 || offset % 4 !== 0) return fail("a component isn't laid out in 4-byte words");
        return `${base(column)} + row * ${stride / 4}u + ${offset / 4}u`;
    };

    /** A 4-byte element of a column, of the row's or, for `up`, of its parent's, at `index`. */
    const readElement = ({ view, boolean }: WasmColumn, address: () => string): Value => {
        if (isNarrow(view)) return fail("it reads an 8 or 16-bit value, such as a boolean or a narrow integer in the CPU layout; give the component a \"storage\" layout");
        const element = `memory[${address()}]`;
        if (boolean) return bool(`${element} != 0u`);
        switch (view) {
            case "f32": return f32(`bitcast<f32>(${element})`);
            case "u32": return u32(element);
            case "i32": return i32(`bitcast<i32>(${element})`);
            default: return fail("it reads an f64 value, such as an entity or a precision-2 number");
        }
    };
    const read = (column: number): Value => readElement(columns[column], () => word(column));
    const readUp = (column: number): Value => {
        const { stride, offset } = upColumns[column];
        return readElement(upColumns[column], () => stride % 4 !== 0 || offset % 4 !== 0 ? fail("a component isn't laid out in 4-byte words") : `${upWord(3 + column)} + parent * ${stride / 4}u + ${offset / 4}u`);
    };

    const store = (column: number, value: Value): string => {
        const { view, boolean, muted } = columns[column];
        if (muted === true) return "";
        // A boolean in a word, as GPU layouts hold one, is 0 or 1; one in a byte is in the CPU's layout.
        if (boolean && view !== "u32") return fail("it writes a byte value, such as a boolean in the CPU layout; give the component a \"storage\" layout");
        const target = `memory[${word(column)}]`;
        if (boolean) return `${target} = select(0u, 1u, ${asBool(value)});`;
        switch (view) {
            case "f32": return `${target} = bitcast<u32>(${asNumber(value)});`;
            case "u32": case "i32": return `${target} = ${asUint(value)};`;
            default: return fail(isNarrow(view) ? "it writes an 8 or 16-bit value, such as a narrow integer in the CPU layout; give the component a \"storage\" layout" : "it writes an f64 value");
        }
    };

    const shift = (value: Value): string => `(${asUint(value)} & 31u)`;

    /** A typed array resource's elements: their array's name, and its first element's word address and length, from the record. */
    const arrayOf = (resource: number): { readonly name: string; readonly address: string; readonly length: string } => {
        const array = arrays(resource);
        if (array === null) return fail("it indexes a resource that isn't a typed array");
        if (elementValue[array.name] === undefined) return fail(`it indexes a ${array.name}, whose 8-byte elements the GPU doesn't hold`);
        const word = (field: string): string => `parameters[${1 + columns.length + upWords + scalarOf({ source: "resource", index: resource, path: [field] })}]`;
        return { name: array.name, address: word("address"), length: word("length") };
    };
    /** An element's index as a u32, and whether it's one of an array's indexes: an integer from 0 below its length. */
    const indexOf = (element: Expression, length: string): { readonly index: string; readonly within: string } => {
        const value = emit(element);
        const valid = value.within === undefined ? "" : `${value.within} && `;
        switch (value.type) {
            case "u32": return { index: value.code, within: `(${valid}${value.code} < ${length})` };
            case "i32": return { index: `bitcast<u32>(${value.code})`, within: `(${valid}bitcast<u32>(${value.code}) < ${length})` };
            case "bool": return { index: asUint(value), within: `(${asUint(value)} < ${length})` };
            case "f32": return { index: `u32(${value.code})`, within: `(${value.code} >= 0.0 && ${value.code} < f32(${length}) && floor(${value.code}) == ${value.code})` };
        }
    };
    /**
     * Element `element` of a typed array resource, NaN where it isn't one of its indexes, as `undefined` reads in
     * arithmetic. A 32-bit integer element keeps its integer type, 0 where it isn't one, as `undefined` is to bitwise
     * operations.
     */
    const readArray = (resource: number, element: Expression): Value => {
        const { name, address, length } = arrayOf(resource);
        const { index, within } = indexOf(element, length);
        // The element past the end, which every array keeps, stands in for an index that isn't one.
        const word = `memory[${address} + min(${index}, ${length})]`;
        switch (integerElement[name]) {
            case "u32": return { code: `select(0u, ${word}, ${within})`, type: "u32", within };
            case "i32": return { code: `select(0i, bitcast<i32>(${word}), ${within})`, type: "i32", within };
            default: return f32(`select(bitcast<f32>(nanBits), ${elementValue[name]?.(word) ?? ""}, ${within})`);
        }
    };
    /** Writes element `element` of a typed array resource, converted as the array does; nothing where it isn't one of its indexes. */
    const storeArray = (resource: number, element: Expression, value: Value): string => {
        const { name, address, length } = arrayOf(resource);
        const { index, within } = indexOf(element, length);
        const word = name === "Float32Array" ? `bitcast<u32>(${asNumber(value)})`
            : name === "Uint8ClampedArray" ? `u32(clamp(round(${asNumber(value)}), 0.0, 255.0))`
            : asUint(value);
        return `if (${within}) { memory[${address} + ${index}] = ${word}; }`;
    };
    /**
     * An array's record in the heap, by its row's or its resource's word: the word address of its element count, its
     * elements' words after it (`gpu.ts`, `ArrayPool`), bound once a row.
     */
    const arrayRecords = new Map<string, string>();
    const recordOf = (array: Program.ArraySource): string => {
        const name = array.kind === "column" ? `a${array.column}` : `r${array.index}`;
        if (!arrayRecords.has(name)) {
            const address = array.kind === "column" ? `memory[${word(array.column)}]`
                : `memory[parameters[${1 + columns.length + upWords + scalarOf({ source: "resource", index: array.index, path: ["address"] })}]]`;
            arrayRecords.set(name, `    let ${name} = ${address};`);
        }
        return name;
    };
    /** Where a leaf of an array's elements is: its view, its byte offset in an element `stride` bytes long, and whether it's a boolean. */
    const arrayLeafOf = (array: Program.ArraySource, path: readonly (number | string)[]): { readonly view: View; readonly offset: number; readonly stride: number; readonly boolean: boolean } => {
        const items = array.kind === "column" ? columns[array.column]?.items : arrays(array.index)?.items;
        const element = array.kind === "column" ? columns[array.column]?.element : (() => {
            const found = arrays(array.index);
            return found === null || found.items !== undefined ? undefined : viewOfArray[found.name];
        })();
        if (element !== undefined && path.length === 0) {
            const bytes = element === "f64" ? 8 : element === "f32" || element === "i32" || element === "u32" ? 4 : element === "u16" || element === "i16" ? 2 : 1;
            return { view: element, offset: 0, stride: bytes, boolean: false };
        }
        const leaf = items?.leaves.find(candidate => candidate.path.length === path.length && candidate.path.every((key, k) => key === path[k]));
        if (items === undefined || leaf === undefined) return fail(`it reads [${path.join(", ")}] of an array's elements, which isn't a leaf of them`);
        return { view: leaf.view, offset: leaf.offset, stride: items.stride, boolean: leaf.boolean };
    };
    /** The word holding a leaf of element `index` (a u32) of the array at record `record`, and the bit its bytes start at. */
    const leafWord = (record: string, index: string, stride: number, offset: number): { readonly word: string; readonly shift: string; readonly constant: number | null } => {
        if (stride % 4 === 0) {
            const scaled = stride === 4 ? index : `${index} * ${stride / 4}u`;
            const words = offset >> 2;
            return { word: `${record} + 1u + ${scaled}${words === 0 ? "" : ` + ${words}u`}`, shift: `${(offset & 3) * 8}u`, constant: (offset & 3) * 8 };
        }
        const byte = `(${index} * ${stride}u + ${offset}u)`;
        return { word: `${record} + 1u + (${byte} >> 2u)`, shift: `((${byte} & 3u) * 8u)`, constant: null };
    };
    const narrowMask = (view: View): string | null => view === "u8" || view === "i8" ? "0xFFu" : view === "u16" || view === "i16" ? "0xFFFFu" : null;
    /** A leaf of an array's element as its view holds it; NaN, 0 or false where `checked` and the index isn't one of its elements. */
    const readArrayElement = (array: Program.ArraySource, element: Expression, checked: boolean, path: readonly (number | string)[]): Value => {
        const record = recordOf(array);
        const { view, offset, stride, boolean } = arrayLeafOf(array, path);
        const { index, within } = indexOf(element, `memory[${record}]`);
        const { word, shift } = leafWord(record, index, stride, offset);
        const mask = narrowMask(view);
        const loaded = `memory[${word}]`;
        let value: Value;
        if (boolean) value = bool(`(((${loaded} >> ${shift}) & ${mask ?? "0xFFFFFFFFu"}) != 0u)`);
        else if (view === "f32") value = f32(`bitcast<f32>(${loaded})`);
        else if (view === "u32") value = u32(loaded);
        else if (view === "i32") value = i32(`bitcast<i32>(${loaded})`);
        else if (view === "u8" || view === "u16") value = u32(`((${loaded} >> ${shift}) & ${mask})`);
        else if (view === "i8" || view === "i16") {
            const bits = view === "i8" ? 24 : 16;
            value = i32(`(bitcast<i32>(${loaded} << (${bits}u - ${shift})) >> ${bits}u)`);
        }
        else return fail("it reads an f64 element, such as a number array's `number`s; declare them F32");
        if (!checked) return value;
        switch (value.type) {
            case "f32": return f32(`select(bitcast<f32>(nanBits), ${value.code}, ${within})`);
            case "bool": return bool(`select(false, ${value.code}, ${within})`);
            case "u32": return { code: `select(0u, ${value.code}, ${within})`, type: "u32", within };
            case "i32": return { code: `select(0i, ${value.code}, ${within})`, type: "i32", within };
        }
    };
    /** Writes a leaf of an array's element, converted as its view converts it; only where the index is one of its elements, unless proven. */
    const storeArrayElement = (array: Program.ArraySource, element: Expression, value: Value, checked: boolean, path: readonly (number | string)[]): string => {
        const record = recordOf(array);
        const { view, offset, stride, boolean } = arrayLeafOf(array, path);
        const { index, within } = indexOf(element, `memory[${record}]`);
        const { word, shift, constant } = leafWord(record, index, stride, offset);
        const target = `memory[${word}]`;
        const mask = boolean ? "0xFFu" : narrowMask(view);
        let stored: string;
        if (mask !== null) {
            const bits = boolean ? `select(0u, 1u, ${asBool(value)})` : `(${asUint(value)} & ${mask})`;
            const kept = constant !== null ? `0x${(~((mask === "0xFFu" ? 0xFF : 0xFFFF) << constant) >>> 0).toString(16).toUpperCase().padStart(8, "0")}u` : `~(${mask} << ${shift})`;
            stored = `${target} = (${target} & ${kept}) | ${constant === 0 ? bits : `(${bits} << ${shift})`};`;
        }
        else if (view === "f32") stored = `${target} = bitcast<u32>(${asNumber(value)});`;
        else if (view === "u32" || view === "i32") stored = `${target} = ${asUint(value)};`;
        else return fail("it writes an f64 element, such as a number array's `number`s; declare them F32");
        return checked ? `if (${within}) { ${stored} }` : stored;
    };

    const localName = (local: number): string => identifier(program.names?.[local] ?? `l_${local}`);
    const regions = new Map(regionsOf(program.body).map(region => [region.id, region]));
    const regionName = (region: Region): string => identifier(`${region.name}_${region.id}`);

    /** Each local's type: an integer type when every assignment has it, else f32 (booleans as 0 or 1). */
    const localKinds: Kind[] = new Array<Kind>(program.locals).fill("f32");
    const assigned: (Kind | undefined)[] = new Array<Kind | undefined>(program.locals);
    const kindOf = (expression: Expression): Kind => {
        switch (expression.kind) {
            case "column": case "upLeaf": {
                const column = expression.kind === "upLeaf" ? upColumns[expression.column] : columns[expression.column];
                return column === undefined ? "f32" : column.boolean ? "bool" : column.view === "u32" ? "u32" : column.view === "i32" ? "i32" : "f32";
            }
            case "upFound": return "bool";
            case "shared": {
                const kind = scalarKinds(scalarOfExpression(expression));
                return kind === "f64" ? "f32" : kind;
            }
            case "local": return localKinds[expression.local];
            case "unary": return expression.operator === "!" ? "bool" : expression.operator === "~" ? "i32" : "f32";
            case "binary":
                switch (expression.operator) {
                    case "&": case "|": case "^": case "<<": case ">>": return "i32";
                    case ">>>": return "u32";
                    case "<": case ">": case "<=": case ">=": case "==": case "!=": case "===": case "!==": return "bool";
                    case "%": {
                        // As `remainder` computes it: of integers of one type, that type.
                        const left = kindOf(expression.left);
                        const { right } = expression;
                        const literal = right.kind === "number" && Number.isInteger(right.value) && right.value !== 0
                            && (left === "u32" ? right.value > 0 && right.value <= 0xFFFFFFFF : Math.abs(right.value) <= 0x7FFFFFFF);
                        return (left === "i32" || left === "u32") && (kindOf(right) === left || literal) ? left : "f32";
                    }
                    default: return "f32";
                }
            case "logical": case "conditional": {
                const [a, b] = expression.kind === "logical" ? [expression.left, expression.right] : [expression.consequent, expression.alternate];
                const left = kindOf(a);
                return left === kindOf(b) ? left : "f32";
            }
            case "math": return expression.name === "clz32" ? "u32" : expression.name === "imul" ? "i32" : "f32";
            case "lane": {
                const region = regions.get(expression.intrinsic);
                return region === undefined ? "f32" : elementKind(region.intrinsic.result);
            }
            case "resourceElement": {
                const array = arrays(expression.index);
                return array === null ? "f32" : integerElement[array.name] ?? "f32";
            }
            case "boolean": return "bool";
            case "arrayLength": return "i32";
            case "arrayElement": {
                const { view, boolean } = arrayLeafOf(expression.array, expression.path);
                return boolean ? "bool" : view === "u32" || view === "u8" || view === "u16" ? "u32" : view === "i32" || view === "i8" || view === "i16" ? "i32" : "f32";
            }
            default: return "f32";
        }
    };
    /** A whole number literal an integer local may be set to, as `let i = 0` is, without making it f32. */
    const isIntegerLiteral = (expression: Expression): boolean => expression.kind === "number" && Number.isInteger(expression.value) && Math.abs(expression.value) <= 0x7FFFFFFF;
    const infer = (body: readonly Statement[]): void => {
        for (const statement of body) {
            if (statement.kind === "set" && isIntegerLiteral(statement.value)) continue;
            if (statement.kind === "set") {
                const kind = kindOf(statement.value);
                const current = assigned[statement.local];
                assigned[statement.local] = current === undefined || current === kind ? kind : "f32";
            }
            else if (statement.kind === "if") {
                infer(statement.consequent);
                infer(statement.alternate);
            }
            else if (statement.kind === "block" || statement.kind === "loop") infer(statement.body);
        }
    };
    for (let pass = 0; pass <= program.locals; pass++) {
        assigned.fill(undefined);
        infer(program.body);
        let changed = false;
        assigned.forEach((kind, local) => {
            const next = kind === "i32" || kind === "u32" ? kind : "f32";
            if (next !== localKinds[local]) {
                localKinds[local] = next;
                changed = true;
            }
        });
        if (!changed) break;
    }

    /**
     * A remainder of integers of one type, exact as WGSL's integer `%` is, which takes the dividend's sign as JS's does;
     * null where either isn't one, computed as numbers.
     */
    const remainder = (left: Value, right: Value): Value | null => {
        const integer = left.type === "i32" || left.type === "u32" ? left.type : null;
        const fits = right.type === integer || (right.literal !== undefined && Number.isInteger(right.literal) && right.literal !== 0
            && (integer === "u32" ? right.literal > 0 && right.literal <= 0xFFFFFFFF : Math.abs(right.literal) <= 0x7FFFFFFF));
        if (integer === null || !fits) return null;
        return integer === "u32" ? u32(`(${asUint(left)} % ${asUint(right)})`) : i32(`(${asInt(left)} % ${asInt(right)})`);
    };

    /** Compares integers of one type exactly, and anything else as numbers. */
    const compare = (operator: string, left: Value, right: Value): Value => {
        const integer = left.type === "i32" || left.type === "u32" ? left.type : right.type === "i32" || right.type === "u32" ? right.type : null;
        const fits = (value: Value): boolean => value.type === integer
            || (value.literal !== undefined && Number.isInteger(value.literal) && (integer === "u32" ? value.literal >= 0 && value.literal <= 0xFFFFFFFF : Math.abs(value.literal) <= 0x7FFFFFFF));
        if (integer !== null && fits(left) && fits(right)) {
            const as = (value: Value): string => integer === "u32" ? asUint(value) : asInt(value);
            const exact = `(${as(left)} ${operator} ${as(right)})`;
            // As NaN compares: unequal to everything.
            const within = [left.within, right.within].filter(test => test !== undefined).join(" && ");
            if (within === "") return bool(exact);
            return bool(operator === "!=" ? `(!(${within}) || ${exact})` : `(${within} && ${exact})`);
        }
        return bool(`(${asNumber(left)} ${operator} ${asNumber(right)})`);
    };

    const emit = (expression: Expression): Value => {
        switch (expression.kind) {
            case "number": return { code: literal(expression.value), type: "f32", literal: expression.value };
            case "boolean": return bool(String(expression.value));
            case "column": return read(expression.column);
            case "upLeaf": return readUp(expression.column);
            case "upFound": return bool(`(${upWord(2)} != 0u)`);
            case "present": throw new Error("A GPU kernel has no optional components.");
            case "resource": case "args": case "shared": {
                const scalar = scalarOfExpression(expression);
                const word = `parameters[${1 + columns.length + upWords + scalarOf(scalar)}]`;
                // A shared value's leaf keeps its type, as its column would: resources and the input are f32.
                switch (scalarKinds(scalar)) {
                    case "i32": return i32(`bitcast<i32>(${word})`);
                    case "u32": return u32(word);
                    case "bool": return bool(`${word} != 0u`);
                    // As an f64 column read: the GPU has no f64, and rounding it would change what the body reads.
                    case "f64": return fail("it reads an f64 value, such as an entity or a precision-2 number");
                    default: return f32(`bitcast<f32>(${word})`);
                }
            }
            case "local": return { code: localName(expression.local), type: localKinds[expression.local] };
            case "unary": {
                const operand = emit(expression.operand);
                switch (expression.operator) {
                    case "-": return f32(`(-${asNumber(operand)})`);
                    case "+": return f32(asNumber(operand));
                    case "!": return bool(`(!${asBool(operand)})`);
                    case "~": return i32(`(~${asInt(operand)})`);
                }
                return fail("it uses an unsupported operator");
            }
            case "binary": {
                const left = emit(expression.left);
                const right = emit(expression.right);
                const a = asNumber(left);
                const b = asNumber(right);
                // `(a + b) | 0` of 32-bit integers wraps as an i32 add does.
                const { left: sum, right: zero } = expression;
                if (expression.operator === "|" && zero.kind === "number" && zero.value === 0 && sum.kind === "binary" && (sum.operator === "+" || sum.operator === "-")) {
                    const operands = [emit(sum.left), emit(sum.right)];
                    if (operands.every(item => item.type === "i32" || (item.literal !== undefined && Number.isInteger(item.literal) && Math.abs(item.literal) <= 0x7FFFFFFF))) {
                        return i32(`(${asInt(operands[0] ?? left)} ${sum.operator} ${asInt(operands[1] ?? right)})`);
                    }
                }
                switch (expression.operator) {
                    case "+": case "-": case "*": case "/": return f32(`(${a} ${expression.operator} ${b})`);
                    case "%": return remainder(left, right) ?? f32(`(${a} % ${b})`);
                    case "**": return f32(`power(${a}, ${b})`);
                    case "<": case ">": case "<=": case ">=": return compare(expression.operator, left, right);
                    case "==": case "===": return compare("==", left, right);
                    case "!=": case "!==": return compare("!=", left, right);
                    case "&": case "|": case "^": return i32(`(${asInt(left)} ${expression.operator} ${asInt(right)})`);
                    case "<<": return i32(`(${asInt(left)} << ${shift(right)})`);
                    case ">>": return i32(`(${asInt(left)} >> ${shift(right)})`);
                    case ">>>": return u32(`(${asUint(left)} >> ${shift(right)})`);
                }
                return fail("it uses an unsupported operator");
            }
            case "logical": {
                const left = emit(expression.left);
                const right = emit(expression.right);
                if (left.type === "bool" && right.type === "bool") return bool(`(${left.code} ${expression.operator} ${right.code})`);
                const same = left.type === right.type && left.type !== "bool";
                const a = same ? left.code : asNumber(left);
                const b = same ? right.code : asNumber(right);
                const type = same ? left.type : "f32";
                // JS returns an operand: `a && b` is `b` when `a` is truthy, `a || b` is `a` when it is.
                return { code: expression.operator === "&&" ? `select(${a}, ${b}, ${asBool(left)})` : `select(${b}, ${a}, ${asBool(left)})`, type };
            }
            case "conditional": {
                const test = asBool(emit(expression.test));
                const consequent = emit(expression.consequent);
                const alternate = emit(expression.alternate);
                if (consequent.type === alternate.type) return { code: `select(${alternate.code}, ${consequent.code}, ${test})`, type: consequent.type };
                return f32(`select(${asNumber(alternate)}, ${asNumber(consequent)}, ${test})`);
            }
            case "math": {
                const values = expression.arguments.map(emit);
                const items = values.map(asNumber);
                const name = expression.name;
                if (values.length === 1 && name === "clz32") return u32(`countLeadingZeros(${asUint(values[0])})`);
                if (values.length === 2 && name === "imul") return i32(`(${asInt(values[0])} * ${asInt(values[1])})`);
                if (items.length === 1 && unaryMath[name] !== undefined) return f32(unaryMath[name] === "" ? items[0] : `${unaryMath[name]}(${items[0]})`);
                if (items.length === 1 && name === "round") return f32(`roundHalfUp(${items[0]})`);
                if (items.length === 1 && name === "log10") return f32(`(log(${items[0]}) * 0.4342944819032518)`);
                if (items.length === 1 && name === "cbrt") return f32(`(sign(${items[0]}) * pow(abs(${items[0]}), 1.0 / 3.0))`);
                if (items.length === 2 && (name === "min" || name === "max")) return f32(`${name}(${items[0]}, ${items[1]})`);
                if (items.length === 2 && name === "atan2") return f32(`atan2(${items[0]}, ${items[1]})`);
                if (items.length === 2 && name === "pow") return f32(`power(${items[0]}, ${items[1]})`);
                if (items.length === 2 && name === "hypot") return f32(`length(vec2f(${items[0]}, ${items[1]}))`);
                return fail(`it uses Math.${name}, which GPU kernels don't support`);
            }
            case "resourceElement": return readArray(expression.index, expression.element);
            case "arrayElement": return readArrayElement(expression.array, expression.element, expression.checked, expression.path);
            case "arrayLength": return i32(`i32(memory[${recordOf(expression.array)}])`);
            case "lane": {
                const region = regions.get(expression.intrinsic);
                if (region === undefined) return emit(expression.value);
                const code = laneOf(regionName(region), region.intrinsic.result, expression.lane);
                return { code, type: elementKind(region.intrinsic.result) };
            }
            default: return fail("it uses lookups");
        }
    };

    /** An intrinsic's operand: an earlier region's whole result, or a value built from its lanes. */
    const operand = (lanes: readonly Expression[], type: Program.ValueType): string => {
        const [first] = lanes;
        const source = first?.kind === "lane" ? regions.get(first.intrinsic) : undefined;
        if (source !== undefined && source.intrinsic.result === type
            && lanes.every((lane, index) => lane.kind === "lane" && lane.intrinsic === source.id && lane.lane === index)) {
            return regionName(source);
        }
        const kind = elementKind(type);
        const items = lanes.map(lane => {
            const value = emit(lane);
            return kind === "i32" ? asInt(value) : kind === "u32" ? asUint(value) : asNumber(value);
        });
        return laneCount(type) === 1 ? items[0] ?? "" : `${type}(${items.join(", ")})`;
    };

    const intrinsicCall = (region: Region): string => {
        const { operation, form, parameters } = region.intrinsic;
        const operands = region.operands.map((lanes, index) => operand(lanes, parameters[index] ?? "f32"));
        switch (form) {
            case "infix": return `(${operands.join(` ${operation} `)})`;
            case "prefix": return `(${operation}${operands[0] ?? ""})`;
            case "call": return `${operation}(${operands.join(", ")})`;
        }
    };

    /**
     * The program's blocks and loops around the statements being emitted, innermost last. Each is a WGSL `loop` that
     * breaks at its end; a branch to the innermost breaks it, or continues it for a loop, and one further out sets
     * `pending` to how many more to leave, which each checks once what it holds ends.
     */
    /** Each, with whether it's the last statement of the one around it, so leaving it leaves that one too. */
    const constructs: { readonly kind: "block" | "loop"; readonly last: boolean }[] = [];
    let pendingUsed = false;
    /** A branch to the construct `depth` out: 0 the innermost. */
    const branch = (depth: number): string => {
        const top = constructs.length - 1;
        const target = constructs[top - depth];
        if (target === undefined) return fail("it branches to a block that isn't there");
        if (depth === 0) return target.kind === "loop" ? "continue;" : "break;";
        // Leaving constructs each last in the next leaves the block they end, or ends the loop's turn, which exits it.
        if (constructs.slice(top - depth + 1).every(inner => inner.last)) return "break;";
        pendingUsed = true;
        return `pending = ${depth}u; break;`;
    };
    /** After a construct inside another ends: whether a branch out of it reached past it, to this one or further. */
    const resume = (indent: string): string => {
        const here = constructs[constructs.length - 1];
        if (here === undefined || !pendingUsed) return "";
        return `\n${indent}if (pending != 0u) { pending = pending - 1u; if (pending == 0u) { ${here.kind === "loop" ? "continue;" : "break;"} } else { break; } }`;
    };
    const construct = (kind: "block" | "loop", body: readonly Statement[], indent: string, last: boolean): string => {
        constructs.push({ kind, last });
        const inner = statements(body, `${indent}    `);
        constructs.pop();
        // A body ending in a branch never reaches its end.
        const ends = body.at(-1)?.kind !== "branch";
        return `${indent}loop {\n${inner}${inner === "" || !ends ? "" : "\n"}${ends ? `${indent}    break;\n` : "\n"}${indent}}${resume(indent)}`;
    };

    const statements = (body: readonly Statement[], indent: string): string => body.map(statement => {
        switch (statement.kind) {
            case "set": {
                const value = emit(statement.value);
                const kind = localKinds[statement.local];
                return `${indent}${localName(statement.local)} = ${kind === "u32" ? asUint(value) : kind === "i32" ? asInt(value) : asNumber(value)};`;
            }
            case "store": return `${indent}${store(statement.column, emit(statement.value))}`;
            case "resourceStore": return `${indent}${storeArray(statement.index, statement.element, emit(statement.value))}`;
            case "arrayStore": return `${indent}${storeArrayElement(statement.array, statement.element, emit(statement.value), statement.checked, statement.path)}`;
            case "block": case "loop": return construct(statement.kind, statement.body, indent, statement === body.at(-1));
            case "branch": return `${indent}${branch(statement.depth)}`;
            case "branchIf": return `${indent}if (${asBool(emit(statement.test))}) { ${branch(statement.depth)} }`;
            // The CPU stamps the whole column once per dispatch instead.
            case "stamp": return "";
            case "if":
                return `${indent}if (${asBool(emit(statement.test))}) {\n${statements(statement.consequent, `${indent}    `)}\n${indent}} else {\n${statements(statement.alternate, `${indent}    `)}\n${indent}}`;
            case "next": return `${indent}return;`;
            case "intrinsic": return `${indent}${regionName(statement)} = ${intrinsicCall(statement)};`;
            default: return fail("it uses lookups");
        }
    }).filter(line => line.trim() !== "").join("\n");

    try {
        const body = statements(program.body, "    ");
        const zero: { readonly [kind: string]: string } = { f32: "0.0", i32: "0i", u32: "0u" };
        const used = usedLocals(program.body);
        const locals = [
            ...arrayRecords.values(),
            ...pendingUsed ? ["    var pending: u32 = 0u;"] : [],
            ...localKinds.flatMap((kind, local) => used.has(local) ? [`    var ${localName(local)}: ${kind} = ${zero[kind]};`] : []),
            ...[...regions.values()].map(region => `    var ${regionName(region)}: ${region.intrinsic.result};`),
        ].join("\n");
        const code = `@group(0) @binding(0) var<storage, read_write> memory: array<u32>;
@group(0) @binding(1) var<storage, read> parameters: array<u32>;
${helpers}
fn kernelRow(row: u32${upMode ? ", parent: u32" : ""}) {
${locals}
${body}
}

@compute @workgroup_size(${workgroupSize})
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
    let ${upMode ? "slot" : "row"} = id.x + id.y * groups.x * ${workgroupSize}u;
    if (${upMode ? "slot" : "row"} >= parameters[0]) { return; }
    ${upMode ? `kernelRow(memory[${upWord(0)} + slot], memory[${upWord(1)} + slot]);` : "kernelRow(row);"}
}
`;
        return { code, scalars };
    }
    catch (error) {
        if (isUnsupported(error)) return error.unsupported;
        throw error;
    }
};

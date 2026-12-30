// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node } from 'estree';
import { arrayColumn, entityRead } from './columns.js';
import { fail } from './failure.js';
import type { Key } from './key.js';
import { arrayIdentity, local, number, type ArraySource, type Expression } from './ir.js';
import { mathConstants, mathFunctions } from './math.js';
import { scalar } from './scalar.js';
import { shapeOf } from './shapes.js';
import { proven, type Scope } from './scope.js';
import { resolveExport } from './link.js';
import { resolvedValue } from './module-value.js';
import type { Out } from './out.js';
import { describeValue, scalarValue, type Value } from './value.js';

const commandNames: ReadonlySet<string> = new Set(["spawn", "despawn", "add", "remove"]);

const literal = (key: Key): number | string | undefined => key.kind === "static" ? key.name : undefined;

/** Indexes a plain JS value. A static index into a resource or the input extends its path. */
const element = (node: Node, scope: Scope, object: Expression, key: Key, optional: boolean): Expression => {
    if (key.kind === "static" && !optional && (object.kind === "resource" || object.kind === "args" || object.kind === "shared")) {
        return { ...object, path: [...object.path, key.name] };
    }
    // A resource indexed at runtime is an array, a typed array's read in place.
    if (key.kind === "value" && !optional && object.kind === "resource" && object.path.length === 0) {
        return { kind: "resourceElement", index: object.index, element: scalar(key.value, node, scope) };
    }
    const index: Expression = key.kind === "static"
        ? typeof key.name === "number" ? number(key.name) : { kind: "string", value: key.name }
        : key.kind === "value" ? scalar(key.value, node, scope)
        : fail(node, `${key.name} is not an index here`);
    return { kind: "element", object, index, optional };
};

/**
 * Whether an index is proven one of an array's, an integer from 0 below its length, by what its scope proved: a local
 * proven so, or such a local plus a whole number no larger than what was proven past it.
 */
const provenIndex = (scope: Scope, array: ArraySource, index: Expression): boolean => {
    const identity = arrayIdentity(array);
    if (index.kind === "local") return proven(scope, index.local, identity);
    if (index.kind === "binary" && index.operator === "+" && index.left.kind === "local" && index.right.kind === "number"
        && Number.isInteger(index.right.value) && index.right.value >= 0) return proven(scope, index.left.local, identity, index.right.value);
    return false;
};

/** How many elements a tuple indexed at runtime has at most, each a test. */
const maximumTuple = 16;

/** A component's or local's tuple of numbers indexed at runtime: a choice of its elements, `undefined` past them; null for any other value. */
const elementOfTuple = (value: Extract<Value, { readonly kind: "component" | "snapshot" }>, index: Expression, node: Node, scope: Scope): Value | null => {
    // Each element's test reads it, so it's one a local holds.
    if (index.kind !== "local" && index.kind !== "number") return null;
    const shape = shapeOf(scope.unit, value);
    if (shape.kind !== "tuple" || shape.items.length > maximumTuple || shape.items.some(item => item.kind !== "leaf")) return null;
    return scalarValue(shape.items.reduceRight<Expression>((alternate, _, k) => ({
        kind: "conditional", test: { kind: "binary", operator: "===", left: index, right: number(k) },
        consequent: scalar(access(value, { kind: "static", name: k }, node, scope, false), node, scope), alternate,
    }), { kind: "nullish", value: "undefined" }));
};

const mathConstant = (name: string): Expression => {
    const value: unknown = Reflect.get(Math, name);
    return number(typeof value === "number" ? value : NaN);
};

/** `value[key]`, resolved at compile time where the kernel subset allows. */
export const access = (value: Value, key: Key, node: Node, scope: Scope, optional: boolean): Value => {
    const signature = scope.unit.signature;
    const name = literal(key);
    switch (value.kind) {
        case "row":
            if (key.kind === "binding") {
                if (!signature.read.has(key.name) && !signature.write.has(key.name)) fail(node, `${key.name} is not in components read or write`);
                // A shared component is the call's archetype's value, which each call takes as a parameter.
                const arrayKind = signature.arrays.get(key.name);
                if (arrayKind !== undefined) {
                    scope.unit.used.read.add(key.name);
                    const column = arrayColumn(scope.unit, key.name);
                    if (arrayKind === "structs") scope.unit.structColumns.add(column);
                    return { kind: "array", array: { kind: "column", column }, component: key.name, structs: arrayKind === "structs" };
                }
                const shared = signature.shared.indexOf(key.name);
                if (shared >= 0) {
                    scope.unit.used.read.add(key.name);
                    return { kind: "dynamic", expression: { kind: "shared", index: shared, path: [] } };
                }
                return { kind: "component", component: key.name, path: [] };
            }
            if (name === "entity") return scalarValue(entityRead(scope.unit));
            return fail(node, "row is indexed by a component in components read or write, or .entity");
        case "context":
            if (name === "resources") return { kind: "resources" };
            if (name === "lookup") return { kind: "lookups" };
            if (name === "reduce") return { kind: "reducers" };
            if (name === "commands") return { kind: "commands" };
            if (name === "up" && scope.unit.up !== null) return { kind: "found", lookup: signature.lookups.length, expression: local(scope.unit.up) };
            return fail(node, "the context holds the declared resources, lookup, reduce and up, and commands");
        case "resources": {
            const constant = key.kind === "binding" ? scope.unit.constants.get(key.name) : undefined;
            if (typeof constant === "number") return scalarValue(number(constant));
            if (typeof constant === "boolean") return scalarValue({ kind: "boolean", value: constant });
            const index = key.kind === "binding" ? signature.resources.indexOf(key.name) : -1;
            if (key.kind !== "binding" || index < 0) return fail(node, `${key.kind === "binding" ? key.name : "resources"} is not in resources read`);
            scope.unit.used.resources.add(key.name);
            const arrayKind = signature.arrays.get(key.name);
            if (arrayKind === "structs") scope.unit.structResources.add(index);
            if (arrayKind !== undefined) return { kind: "array", array: { kind: "resource", index }, component: null, structs: arrayKind === "structs" };
            return { kind: "dynamic", expression: { kind: "resource", index, path: [] } };
        }
        case "reducers": {
            const reduced = key.kind === "binding" ? signature.reduced.findIndex(entry => entry.resource === key.name) : -1;
            return reduced >= 0 ? { kind: "reducer", reduced } : fail(node, "reduce is indexed by a resource in the declaration's resources.reduce");
        }
        case "lookups": {
            const lookup = signature.lookups.findIndex(entry => entry.name === name);
            return lookup >= 0 ? { kind: "lookup", lookup } : fail(node, "lookup holds the declaration's lookups, by name");
        }
        case "found": {
            // The lookup after the declaration's is `up`'s.
            const up = value.lookup === signature.lookups.length ? signature.up : null;
            const lookup = up ?? signature.lookups[value.lookup];
            // A lookup by entity with `changed` gives it after what it reads.
            if (up === null && lookup !== undefined && "watches" in lookup && lookup.watches && name === "changed") {
                return { kind: "dynamic", expression: { kind: "element", object: value.expression, index: number(lookup.read.length), optional } };
            }
            const index = key.kind === "binding" ? (lookup?.read ?? []).indexOf(key.name) : -1;
            if (lookup === undefined || key.kind !== "binding" || index < 0) return fail(node, up === null ? "a lookup result is indexed by a component in that lookup's read, or by changed with changed declared" : "up is indexed by a component in up.read");
            if (up !== null) {
                // Read straight from the parent's columns, at the parent's row.
                scope.unit.used.up.add(key.name);
                return { kind: "component", component: key.name, path: [], up: true, ...optional ? { optional } : {} };
            }
            else {
                const used = scope.unit.used.lookups;
                const name = signature.lookups[value.lookup]?.name ?? "";
                used.set(name, (used.get(name) ?? new Set()).add(key.name));
            }
            return { kind: "dynamic", expression: { kind: "element", object: value.expression, index: number(index), optional } };
        }
        case "indexed":
            // A unique index's result is its first row.
            if (name === "length") return scalarValue({ kind: "listLength", list: value.list, lookup: value.lookup });
            if (name === "changed") return scalarValue({ kind: "listChanged", list: value.list, lookup: value.lookup });
            if (name === "at") return { kind: "listAt", lookup: value.lookup, list: value.list };
            return access({ kind: "indexRow", lookup: value.lookup, row: value.first }, key, node, scope, optional);
        case "indexRow": {
            if (name === "entity") return scalarValue({ kind: "rowEntity", row: value.row, lookup: value.lookup });
            const lookup = signature.lookups[value.lookup];
            const read = key.kind === "binding" ? (lookup?.read ?? []).indexOf(key.name) : -1;
            if (lookup === undefined || key.kind !== "binding" || read < 0) return fail(node, "a lookup's row is indexed by a component in that lookup's read, or .entity");
            const used = scope.unit.used.lookups;
            used.set(lookup.name, (used.get(lookup.name) ?? new Set()).add(key.name));
            return { kind: "rowRead", lookup: value.lookup, row: value.row, read, path: [] };
        }
        case "rowRead":
            return name === undefined
                ? fail(node, "component values are indexed by literal elements or field names")
                : { ...value, path: [...value.path, name] };
        case "dynamic":
            return { kind: "dynamic", expression: element(node, scope, value.expression, key, optional) };
        case "array": {
            if (name === "length") return scalarValue({ kind: "arrayLength", array: value.array });
            if (optional) return fail(node, "an array of numbers is never null in a kernel: index it directly");
            const index: Expression | null = key.kind === "static" && typeof key.name === "number" ? number(key.name)
                : key.kind === "value" ? scalar(key.value, node, scope) : null;
            if (index === null) return fail(node, "an array of numbers in a kernel gives its elements, by index, and its length");
            const checked = !provenIndex(scope, value.array, index);
            const { replacing } = scope.unit;
            if (replacing !== null && replacing.identity === arrayIdentity(value.array) && !(index.kind === "local" && index.local === replacing.index)) replacing.reads = true;
            if (value.structs) return { kind: "arrayItem", array: value.array, element: index, checked, path: [] };
            return scalarValue({ kind: "arrayElement", array: value.array, element: index, checked, path: [] });
        }
        case "arrayItem":
            return name === undefined ? fail(node, "a struct's members in an array are indexed by literal elements or field names") : { ...value, path: [...value.path, name] };
        case "tuple":
            return typeof name === "number" && value.items[name] !== undefined
                ? value.items[name]
                : fail(node, "tuple elements are indexed by an in-range literal");
        case "struct": {
            const field = value.fields.find(([fieldName]) => fieldName === name);
            return field ? field[1] : fail(node, `no field ${String(name)}`);
        }
        case "component":
        case "snapshot":
            if (name === undefined && key.kind === "value") {
                const chosen = elementOfTuple(value, scalar(key.value, node, scope), node, scope);
                if (chosen !== null) return chosen;
            }
            return name === undefined
                ? fail(node, "component values are indexed by literal elements or field names")
                : { ...value, path: [...value.path, name] };
        case "math":
            if (typeof name === "string" && mathConstants.has(name)) return scalarValue(mathConstant(name));
            if (typeof name === "string" && mathFunctions.has(name)) return { kind: "method", owner: "math", name };
            return fail(node, `Math.${String(name)} is not in the kernel subset`);
        case "namespace": {
            const link = scope.unit.link;
            if (typeof name !== "string" || link === null) return fail(node, "namespaces are indexed by an export name");
            const out: Out = [];
            const member = resolvedValue(node, resolveExport(link, value.file, name), scope, out);
            return out.length === 0 ? member : fail(node, `${name} must be a function or a literal constant`);
        }
        case "commands":
            if (typeof name === "string" && commandNames.has(name)) return { kind: "method", owner: "commands", name };
            return fail(node, "commands has spawn, despawn, add and remove");
        default:
            return fail(node, `${describeValue(value)} can't be indexed`);
    }
};

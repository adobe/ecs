// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { FunctionDeclaration, MaybeNamedFunctionDeclaration, Node, Pattern } from 'estree';
import { children, declaredIn, isFunction, patternNames } from './estree.js';
import { fail } from './failure.js';
import type { ModuleScope } from './module-scope.js';
import type { ArrayKind } from './augmentations.js';
import type { Rewrite, Slice } from './rewrites.js';

// Arrays of numbers in system bodies (design.md, "An array's storage"): a body is given a view of an array's elements,
// valid while it runs. The build follows each value it's given through its row or resources, and the `const`s and
// parameters of the module's functions it's passed to: a use that keeps it inside the run reads the view itself; one
// that may keep it past the run is an escape, given a copy, an array, where the body only reads the value, and failing
// the build where the body may write its elements, as the view it holds is its storage.

/** Where a body's arrays of numbers come from: its row, or its resources. */
type Group = "row" | "resources";

/** What a body does with arrays of numbers: what it may write elements of, by group and key as written, and its rewrites. */
export type ArrayUses = {
    readonly row: ReadonlySet<string>;
    readonly resources: ReadonlySet<string>;
    /** Its escapes, by group and key: where a value it's given may be kept past its run. */
    readonly escapes: readonly Escape[];
    readonly rewrites: readonly Rewrite[];
    /** Whether a rewrite calls the module's function mapping a typed array into an array. */
    readonly maps: boolean;
    /** The functions of the sites of structs' members the rewrites call, each declared once in the module. */
    readonly sites: readonly string[];
};

/** The function a module's rewrites call to map a typed array into an array, by its name; `array` names the global `Array`. */
export const mapFunction = (name: string, array: string): string =>
    `function ${name}(values, f) { const length = values.length; const mapped = new ${array}(length); for (let i = 0; i < length; i++) mapped[i] = f(values[i], i); return mapped; }`;

/** Where a value may be kept, why, and what to do instead where a copy wouldn't do what the body means. */
type Escaped = { readonly at: Node; readonly why: string; readonly instead?: string };
type Escape = Escaped & { readonly group: Group; readonly key: string; readonly structs: boolean };

/** Calls that change an array's length, or that a typed array doesn't have. */
const lengthChanging: ReadonlySet<string> = new Set(["push", "pop", "shift", "unshift", "splice"]);
const missing: ReadonlySet<string> = new Set(["concat", "flat", "flatMap", "toSpliced"]);
/** Calls that write elements in place, keeping the length. */
const inPlace: ReadonlySet<string> = new Set(["fill", "reverse", "copyWithin", "sort"]);
/** Calls that give a new array, which a typed array gives as another typed array: called as an array's, they give an array. */
const fresh: ReadonlySet<string> = new Set(["map", "filter", "slice", "toSorted", "toReversed", "with"]);
/** Calls that read the elements and keep nothing, by the position their callback is passed the array at, if they take one. */
const reading: ReadonlyMap<string, number> = new Map([
    ["at", -1], ["indexOf", -1], ["lastIndexOf", -1], ["includes", -1], ["join", -1], ["toString", -1], ["toLocaleString", -1],
    ["every", 2], ["some", 2], ["forEach", 2], ["find", 2], ["findIndex", 2], ["findLast", 2], ["findLastIndex", 2],
    ["reduce", 3], ["reduceRight", 3],
]);
/** Calls giving an iterator over the elements, read in place by a `for…of` over it. */
const iterating: ReadonlySet<string> = new Set(["entries", "keys", "values"]);

/** Whether `value`, a child of `parent`, is only tested: compared with null, or used as a condition. */
const isTested = (value: Node, parent: Node | undefined): boolean => {
    switch (parent?.type) {
        case "BinaryExpression": {
            const other = parent.left === value ? parent.right : parent.left;
            return ["===", "!==", "==", "!="].includes(parent.operator) && other.type === "Literal" && other.value === null;
        }
        case "IfStatement": case "ConditionalExpression": case "WhileStatement": case "DoWhileStatement": case "ForStatement": return "test" in parent && parent.test === value;
        case "UnaryExpression": return parent.operator === "!";
        case "LogicalExpression": return parent.operator === "&&" && parent.left === value;
        default: return false;
    }
};

/** Whether `node`, a child of `parent`, names a property or label, or declares a binding, rather than referring to one. */
const isName = (node: Node, parent: Node | undefined): boolean => {
    switch (parent?.type) {
        case "MemberExpression": return parent.property === node && !parent.computed;
        case "Property": return parent.key === node && !parent.computed && !parent.shorthand;
        case "MethodDefinition": case "PropertyDefinition": return parent.key === node && !parent.computed;
        case "LabeledStatement": case "BreakStatement": case "ContinueStatement": return true;
        case "VariableDeclarator": return parent.id === node;
        default: return false;
    }
};

/**
 * Whether `member` is written: assigned, updated or deleted, where `ancestors` ends with its parent; a property's value
 * is written in a pattern, which `grandparent` says it is, and read in an object.
 */
const isWritten = (member: Node, parent: Node | undefined, grandparent: Node | undefined): boolean =>
    (parent?.type === "AssignmentExpression" && parent.left === member) || parent?.type === "UpdateExpression"
    || (parent?.type === "UnaryExpression" && parent.operator === "delete")
    || ((parent?.type === "ForOfStatement" || parent?.type === "ForInStatement") && parent.left === member)
    || parent?.type === "ArrayPattern" || parent?.type === "AssignmentPattern" || parent?.type === "RestElement"
    || (parent?.type === "Property" && parent.value === member && grandparent?.type === "ObjectPattern");

/** The name of the property a non-computed member reads; null for a computed one. */
const propertyName = (member: Node): string | null =>
    member.type === "MemberExpression" && !member.computed && member.property.type === "Identifier" ? member.property.name : null;

/** A function's body, for its references: its block, or an arrow's expression. */
type FunctionNode = Node & { readonly params: readonly Pattern[]; readonly body: Node };

const isFunctionNode = (node: Node): node is FunctionNode => isFunction(node);

/** The ancestors of every node of `root`, each list ending with the node's parent. */
const ancestorsIn = (root: Node): ReadonlyMap<Node, readonly Node[]> => {
    const found = new Map<Node, readonly Node[]>();
    const stack: Node[] = [];
    const visit = (node: Node): void => {
        found.set(node, [...stack]);
        stack.push(node);
        for (const child of children(node)) visit(child);
        stack.pop();
    };
    visit(root);
    return found;
};

/** The innermost function around `node`, among its ancestors. */
const functionAround = (ancestors: readonly Node[]): Node | undefined => {
    for (let i = ancestors.length - 1; i >= 0; i--) if (isFunction(ancestors[i])) return ancestors[i];
    return undefined;
};

/**
 * What a body does with the arrays of numbers it's given: `isArray` says which keys, as written, are arrays of
 * numbers; the row and context are the parameters at `positions`, or -1. Fails the build for a call that changes an
 * array's length or that a typed array lacks, and for assigning its `length`.
 */
export const arrayUsesOf = (
    body: Node, positions: { readonly row: number; readonly context: number }, module: ModuleScope, kindOf: (key: string) => ArrayKind | undefined,
    /**
     * The names of the module's functions the rewrites call: mapping, copying, each site's of a struct's member, and
     * filling a whole value's storage; how many numbers a vector namespace's values hold, by its local name; the
     * names declared around the body; and what the code written names the global `Array` by.
     */
    names: {
        readonly map: string; readonly copy: string; readonly site: (base: string) => string;
        readonly into: string; readonly copyInto: string; readonly vector: (name: string) => number | undefined;
        readonly around: ReadonlySet<string>; readonly array: string;
    },
): ArrayUses => {
    const isArray = (key: string): boolean => kindOf(key) !== undefined;
    const uses = { row: new Set<string>(), resources: new Set<string>() };
    const sites: string[] = [];
    let maps = false;
    const escapes: Escape[] = [];
    const rewrites: Rewrite[] = [];
    if (!isFunctionNode(body)) return { ...uses, escapes, rewrites, maps, sites };
    const declared = new Map<string, number>();
    declaredIn(body.body, name => declared.set(name, (declared.get(name) ?? 0) + 1));
    const parameters = new Set(body.params.flatMap(parameter => patternNames(parameter)));
    const isModuleName = (name: string): boolean => module.has(name) && !declared.has(name) && !parameters.has(name);
    /** The key `node` names as written: a module-scope binding, or a namespace's member; null for any other. */
    const keyOf = (node: Node): string | null => {
        if (node.type === "Identifier") return isModuleName(node.name) ? node.name : null;
        if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
        const object = keyOf(node.object);
        return object === null ? null : `${object}.${node.property.name}`;
    };
    const assigned = new Set<string>();
    const findAssigned = (node: Node): void => {
        if (node.type === "AssignmentExpression" && node.left.type === "Identifier") assigned.add(node.left.name);
        if (node.type === "UpdateExpression" && node.argument.type === "Identifier") assigned.add(node.argument.name);
        for (const child of children(node)) findAssigned(child);
    };
    findAssigned(body.body);
    /** A name that holds one value for its whole scope: declared once and never assigned. */
    const isSteady = (name: string): boolean => !assigned.has(name) && (declared.get(name) ?? 0) + (parameters.has(name) ? 1 : 0) === 1;

    const row = positions.row < 0 ? undefined : body.params[positions.row];
    const context = positions.context < 0 ? undefined : body.params[positions.context];
    const rowName = row?.type === "Identifier" && isSteady(row.name) ? row.name : null;
    const contextName = context?.type === "Identifier" && isSteady(context.name) ? context.name : null;
    /** Names bound to the resources. */
    const resourceNames = new Set<string>();
    /** Names bound to a value of an array, by its group and key, with the function declaring them, and the name as it declares it. */
    const aliases = new Map<string, { readonly group: Group; readonly key: string; readonly scope: Node; readonly declaration: Node }>();
    /** Binds the names a pattern destructures by array keys, from a value of `group`. */
    const destructure = (pattern: Pattern, group: Group, scope: Node): void => {
        if (pattern.type !== "ObjectPattern") return;
        for (const property of pattern.properties) {
            if (property.type !== "Property" || !property.computed) continue;
            const key = keyOf(property.key);
            if (key === null || !isArray(key)) continue;
            const value = property.value.type === "AssignmentPattern" ? property.value.left : property.value;
            if (value.type === "Identifier" && isSteady(value.name)) aliases.set(value.name, { group, key, scope, declaration: value });
            // Its elements or its length, read as it's destructured, keep nothing of it.
            else if (value.type === "ArrayPattern" || (value.type === "ObjectPattern" && value.properties.every(item => item.type === "Property" && !item.computed && item.key.type === "Identifier" && item.key.name === "length"))) continue;
            else fail(property, `the build can't follow ${key}, an array, destructured this way: give it a name of its own that's never assigned or declared again, or read it as row[${key}]`);
        }
    };
    if (row !== undefined && row.type === "ObjectPattern") destructure(row, "row", body);
    if (context?.type === "ObjectPattern") {
        for (const property of context.properties) {
            if (property.type !== "Property" || property.computed || property.key.type !== "Identifier" || property.key.name !== "resources") continue;
            if (property.value.type === "Identifier" && isSteady(property.value.name)) resourceNames.add(property.value.name);
            else if (property.value.type === "ObjectPattern") destructure(property.value, "resources", body);
        }
    }
    /** The group `node` is: the row, the resources by name, or `context.resources`. */
    const groupOf = (node: Node): Group | null => {
        if (node.type === "Identifier") return node.name === rowName ? "row" : resourceNames.has(node.name) ? "resources" : null;
        if (node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier" && node.object.name === contextName
            && propertyName(node) === "resources") return "resources";
        return null;
    };
    // Names bound to the resources, and values destructured from a group, by `const`s.
    const collect = (node: Node, scope: Node): void => {
        if (node.type === "VariableDeclarator" && node.init !== null && node.init !== undefined) {
            if (node.id.type === "Identifier" && isSteady(node.id.name) && node.init.type === "MemberExpression" && groupOf(node.init) === "resources") resourceNames.add(node.id.name);
            else if (node.id.type === "ObjectPattern" && node.init.type === "Identifier" && node.init.name === contextName) {
                for (const property of node.id.properties) {
                    if (property.type !== "Property" || property.computed || property.key.type !== "Identifier" || property.key.name !== "resources") continue;
                    if (property.value.type === "Identifier" && isSteady(property.value.name)) resourceNames.add(property.value.name);
                    else if (property.value.type === "ObjectPattern") destructure(property.value, "resources", scope);
                }
            }
            else if (node.id.type === "ObjectPattern") {
                const group = groupOf(node.init);
                if (group !== null) destructure(node.id, group, scope);
            }
        }
        for (const child of children(node)) collect(child, isFunction(node) ? node : scope);
    };
    collect(body.body, body);
    const parents = ancestorsIn(body);

    /** By function, whether `Array` is the global in it: nothing it, the module or what's around the body declares. */
    const globalArrays = new Map<Node, boolean>();
    /** Whether `node`, in the function `root`, is a call of the global `Array.from`, which reads what it's given and passes its callback an element and an index. */
    const isArrayFrom = (node: Node | undefined, root: Node | undefined): node is Node & { readonly type: "CallExpression" } => {
        if (root === undefined || node?.type !== "CallExpression" || propertyName(node.callee) !== "from" || node.callee.type !== "MemberExpression"
            || node.callee.object.type !== "Identifier" || node.callee.object.name !== "Array") return false;
        let global = globalArrays.get(root);
        if (global === undefined) {
            global = !module.has("Array") && !(root === body && names.around.has("Array"));
            declaredIn(root, name => { if (name === "Array") global = false; });
            globalArrays.set(root, global);
        }
        return global;
    };

    /** Names of `const`s holding an array of structs, and of any array. */
    const structNames = new Set<string>();
    const constNames = new Set<string>();
    /** The calls of `map` a whole value written fuses, whose arrays are read in place. */
    const fused = new Set<Node>();

    /** A replacement's text, given the slicing that applies the replacements inside it. */
    type Text = (slice: Slice) => string;

    /** What following a value found: whether it may write elements, and each place it escapes. */
    type Found = { written: boolean; readonly escapes: Escaped[]; readonly structs: boolean };

    /** By function and parameter position: what a call passing an array there does with it, once followed. */
    const callees = new Map<Node, Map<number, Found>>();

    /** Whether a node is computed only from names and literals, so it reads the same each time and changes nothing. */
    const simple = (node: Node): boolean => node.type === "Identifier" || node.type === "Literal"
        || (node.type === "MemberExpression" && simple(node.object) && (!node.computed || simple(node.property)));

    /** The text of a value written, with whether it needs no parentheses as an operand. */
    type Part = { readonly text: Text; readonly atomic: boolean };
    /** A leaf, or a part, a whole value written stores, by its path in the element, and its value; `node` the value's node unless it's computed from its parts. */
    type Entry = { readonly path: Path; readonly part: Part; readonly node: Node | null };
    /** By node, text replacing it inside a whole value written: a mapped element's members, as their leaves' reads. */
    type Substitutions = ReadonlyMap<Node, { readonly site: string; readonly at: string; readonly path: Path }>;
    const noSubstitutions: Substitutions = new Map();

    const literalKey = (node: Node): string | number | null =>
        node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "number") ? node.value : null;

    /** A site's function reading the leaf, or a copy of the part, at `path` of an element; reads of the same path share one. */
    const readSites = new Map<string, string>();
    const readSite = (base: string, path: Path): string => {
        const key = `${base} ${JSON.stringify(path)}`;
        const known = readSites.get(key);
        if (known !== undefined) return known;
        const name = names.site(base);
        // Past the end a leaf in storage reads as undefined, so a copy's does.
        const member = path.map(item => `?.[${JSON.stringify(item)}]`).join("");
        sites.push(`function ${name}(v, i) { let l = ${name}.l; if (l === undefined || l.items !== v?.items) { if (typeof v?.leaf !== "function") return v[i]${member}; l = ${name}.l = v.leaf(${JSON.stringify(path)}); } return l.read(v, i); }`);
        readSites.set(key, name);
        return name;
    };
    /** A site's function writing the leaf, or each leaf of the part, at `path` of an element. */
    const storeSite = (path: Path): string => {
        const name = names.site("leafStore$");
        const member = path.map(item => `[${JSON.stringify(item)}]`).join("");
        sites.push(`function ${name}(v, i, x) { let l = ${name}.l; if (l === undefined || l.items !== v?.items) { if (typeof v?.leaf !== "function") return v[i]${member} = x; l = ${name}.l = v.leaf(${JSON.stringify(path)}); } return l.write(v, i, x); }`);
        return name;
    };
    /**
     * A site's function writing several leaves, or parts, of an element at once, each given as an argument: a tuple
     * or struct written whole, stored with no value made. An array that isn't one of structs is given the value whole.
     */
    const elementStoreSite = (base: Path, paths: readonly Path[]): string => {
        const name = names.site("elementStore$");
        const member = base.map(item => `[${JSON.stringify(item)}]`).join("");
        const parameters = paths.map((_, k) => `x${k}`);
        sites.push(`function ${name}(v, i, ${parameters.join(", ")}) { let w = ${name}.w; if (w === undefined || w.items !== v?.items) { `
            + `if (typeof v?.writer !== "function") { v[i]${member} = ${literalOf(paths.map(path => path.slice(base.length)), parameters)}; return; } w = ${name}.w = v.writer(${JSON.stringify(paths)}); } `
            + `w.write(v, i, ${parameters.join(", ")}); }`);
        return name;
    };

    /** Whether a node is an operand needing no parentheses. */
    const isAtomic = (node: Node): boolean => node.type === "Identifier" || node.type === "Literal" || node.type === "MemberExpression" || node.type === "CallExpression" || node.type === "ArrayExpression";
    const operand = (part: Part, slice: Slice): string => part.atomic ? part.text(slice) : `(${part.text(slice)})`;
    /** A node's text, with what `substitutions` replaces inside it replaced. */
    const textOf = (node: Node, substitutions: Substitutions): Text => slice => slice(node.start, node.end, [...substitutions].flatMap(([{ start, end }, { site, at }]) =>
        start >= node.start && end <= node.end ? [{ start, end, text: () => `${site}(${at})` }] : []));
    const partOf = (node: Node, substitutions: Substitutions): Part => ({ text: textOf(node, substitutions), atomic: isAtomic(node) || substitutions.has(node) });

    /** A member of a struct of an array of structs at an index, `values[i].a.b`, named and indexed simply, as reading it each time reads the same. */
    const structMemberAt = (node: Node): { readonly value: Node; readonly index: Node; readonly path: Path } | null => {
        const path: (string | number)[] = [];
        let at = node;
        while (at.type === "MemberExpression") {
            const object: Node = at.object;
            const key = at.computed ? literalKey(at.property) : at.property.type === "Identifier" ? at.property.name : null;
            if (at.computed && key === null) {
                const access = arrayAccess(object);
                const alias = object.type === "Identifier" ? aliases.get(object.name) : undefined;
                const named = object.type === "Identifier" && structNames.has(object.name);
                const kind = access !== null ? kindOf(access.key) : alias !== undefined ? kindOf(alias.key) : named ? "structs" : undefined;
                return kind === "structs" && simple(object) && simple(at.property) ? { value: object, index: at.property, path: path.reverse() } : null;
            }
            if (key === null) return null;
            path.push(key);
            at = object;
        }
        return null;
    };

    /** Vectors' arithmetic, per number, by function name: what each number of the result is of each argument's. */
    const vectorFunctions: ReadonlyMap<string, { readonly vectors: readonly boolean[]; readonly of: (parts: readonly Part[], slice: Slice) => string; readonly atomic: boolean }> = new Map([
        ["add", { vectors: [true, true], of: ([a, b], slice) => `${a && operand(a, slice)} + ${b && operand(b, slice)}`, atomic: false }],
        ["subtract", { vectors: [true, true], of: ([a, b], slice) => `${a && operand(a, slice)} - ${b && operand(b, slice)}`, atomic: false }],
        ["multiply", { vectors: [true, true], of: ([a, b], slice) => `${a && operand(a, slice)} * ${b && operand(b, slice)}`, atomic: false }],
        ["scale", { vectors: [true, false], of: ([a, b], slice) => `${a && operand(a, slice)} * ${b && operand(b, slice)}`, atomic: false }],
        ["negate", { vectors: [true], of: ([a], slice) => `-${a && operand(a, slice)}`, atomic: false }],
        ["min", { vectors: [true, true], of: ([a, b], slice) => `Math.min(${a?.text(slice)}, ${b?.text(slice)})`, atomic: true }],
        ["max", { vectors: [true, true], of: ([a, b], slice) => `Math.max(${a?.text(slice)}, ${b?.text(slice)})`, atomic: true }],
    ]);

    /** A call of a vector namespace's arithmetic, `Vec3.add(a, b)`, as each of its numbers; null where it isn't one, or an argument can't be read per number. */
    const vectorParts = (node: Node, substitutions: Substitutions): readonly Part[] | null => {
        if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || node.callee.computed || node.callee.object.type !== "Identifier"
            || node.callee.property.type !== "Identifier" || !isModuleName(node.callee.object.name)) return null;
        const size = names.vector(node.callee.object.name);
        const operation = vectorFunctions.get(node.callee.property.name);
        if (size === undefined || operation === undefined || node.arguments.length !== operation.vectors.length) return null;
        const byArgument: (readonly Part[])[] = [];
        for (const [position, argument] of node.arguments.entries()) {
            if (argument.type === "SpreadElement") return null;
            const parts = operation.vectors[position] ? componentsOf(argument, size, substitutions)
                : simple(argument) || substitutions.has(argument) ? Array.from({ length: size }, () => partOf(argument, substitutions)) : null;
            if (parts === null) return null;
            byArgument.push(parts);
        }
        return Array.from({ length: size }, (_, k) => ({ text: slice => operation.of(byArgument.map(parts => parts[k] ?? { text: () => "NaN", atomic: true }), slice), atomic: operation.atomic }));
    };

    /** A vector's `size` numbers, each read where it's used; null where they can't be. */
    const componentsOf = (node: Node, size: number, substitutions: Substitutions): readonly Part[] | null => {
        if (node.type === "ArrayExpression") {
            if (node.elements.length !== size || node.elements.some(item => item === null || item.type === "SpreadElement")) return null;
            return node.elements.map(item => partOf(item ?? node, substitutions));
        }
        const vector = vectorParts(node, substitutions);
        if (vector !== null) return vector.length === size ? vector : null;
        const mapped = substitutions.get(node);
        if (mapped !== undefined) {
            return Array.from({ length: size }, (_, k) => {
                const site = readSite("leafRead$", [...mapped.path, k]);
                return { text: () => `${site}(${mapped.at})`, atomic: true };
            });
        }
        const member = structMemberAt(node);
        if (member !== null) {
            return Array.from({ length: size }, (_, k) => {
                const site = readSite("leafRead$", [...member.path, k]);
                return { text: slice => `${site}(${slice(member.value.start, member.value.end)}, ${slice(member.index.start, member.index.end)})`, atomic: true };
            });
        }
        if (!simple(node) || node.type === "Literal") return null;
        return Array.from({ length: size }, (_, k) => ({ text: slice => `${textOf(node, substitutions)(slice)}[${k}]`, atomic: true }));
    };

    /** A whole value written at `base` of an element, as the leaves or parts its literals and vectors' arithmetic give. */
    const flatten = (node: Node, base: Path, substitutions: Substitutions): readonly Entry[] => {
        if (node.type === "ObjectExpression" && node.properties.every(property => property.type === "Property" && property.kind === "init" && !property.method
            && (property.computed ? literalKey(property.key) !== null : property.key.type === "Identifier")
            // A shorthand property's array is written with its key, so it stays in its literal.
            && !(property.shorthand && property.value.type === "Identifier" && (aliases.has(property.value.name) || constNames.has(property.value.name))))) {
            return node.properties.flatMap(property => {
                if (property.type !== "Property") return [];
                const key = property.computed ? literalKey(property.key) : property.key.type === "Identifier" ? property.key.name : null;
                return key === null ? [] : flatten(property.value, [...base, key], substitutions);
            });
        }
        if (node.type === "ArrayExpression" && node.elements.every(item => item !== null && item.type !== "SpreadElement")) {
            return node.elements.flatMap((item, k) => item === null ? [] : flatten(item, [...base, k], substitutions));
        }
        const vector = vectorParts(node, substitutions);
        if (vector !== null) return vector.map((part, k) => ({ path: [...base, k], part, node: null }));
        return [{ path: base, part: partOf(node, substitutions), node }];
    };

    /**
     * A member of an array of structs at an index, `value[index].a.b`, its path literal keys: a read of it a call of
     * its site's read, a copy where it isn't a leaf, and an assignment of it a call of its site's write, of that leaf
     * alone; each site's leaf made once for the array's element layout, at its first call.
     */
    const structMember = (value: Node, element: Node & { readonly type: "MemberExpression" }, ancestors: readonly Node[], found: Found, rewrite: boolean): void => {
        if (!rewrite) return void found.escapes.push({ at: value, why: "its members are read inside a function the build doesn't rewrite" });
        const path: (string | number)[] = [];
        let top: Node = element;
        let depth = ancestors.length - 1;
        for (;;) {
            const up = ancestors[depth - 1];
            if (up?.type !== "MemberExpression" || up.object !== top) break;
            if (!up.computed && up.property.type === "Identifier") path.push(up.property.name);
            else if (up.computed && up.property.type === "Literal" && (typeof up.property.value === "number" || typeof up.property.value === "string")) path.push(up.property.value);
            else {
                if (isWritten(up, ancestors[depth - 2], ancestors[depth - 3])) fail(up, "a member of a struct in an array is written by its name or a literal index");
                break;
            }
            top = up;
            depth--;
        }
        const parent = ancestors[depth - 1];
        const index = element.property;
        const siteOf = (base: string, write: boolean): string => write ? storeSite(path) : readSite(base, path);
        const at = (slice: Slice): string => `${slice(value.start, value.end)}, ${slice(index.start, index.end)}`;
        if (parent?.type === "AssignmentExpression" && parent.left === top) {
            found.written = true;
            // A tuple, a struct or Vec3's arithmetic written whole, in a statement: each leaf stored, with no value made.
            const entries = parent.operator === "=" && ancestors[depth - 2]?.type === "ExpressionStatement" ? flatten(parent.right, path, noSubstitutions) : null;
            if (entries !== null && (entries.length !== 1 || entries[0]?.node === null)) {
                const store = elementStoreSite(path, entries.map(entry => entry.path));
                return void rewrites.push({ start: parent.start, end: parent.end, text: slice => `${store}(${at(slice)}, ${entries.map(entry => entry.part.text(slice)).join(", ")})` });
            }
            const store = siteOf("leafStore$", true);
            if (parent.operator === "=") return void rewrites.push({ start: parent.start, end: parent.end, text: slice => `${store}(${at(slice)}, ${slice(parent.right.start, parent.right.end)})` });
            const operator = parent.operator.slice(0, -1);
            if (!isBinaryOperator(operator) || !simple(value) || !simple(index)) fail(parent, `write a struct's member in an array as \`values[i].a = values[i].a ${operator} …\` here`);
            const read = siteOf("leafRead$", false);
            return void rewrites.push({ start: parent.start, end: parent.end, text: slice => `${store}(${at(slice)}, ${read}(${at(slice)}) ${operator} (${slice(parent.right.start, parent.right.end)}))` });
        }
        if (parent?.type === "UpdateExpression") {
            found.written = true;
            const statement = ancestors[depth - 2];
            if (!simple(value) || !simple(index) || !(statement?.type === "ExpressionStatement" || (statement?.type === "ForStatement" && statement.update === parent))) {
                fail(parent, `write a struct's member in an array as \`values[i].a = values[i].a ${parent.operator === "++" ? "+" : "-"} 1\` here`);
            }
            const store = siteOf("leafStore$", true);
            const read = siteOf("leafRead$", false);
            return void rewrites.push({ start: parent.start, end: parent.end, text: slice => `${store}(${at(slice)}, ${read}(${at(slice)}) ${parent.operator === "++" ? "+" : "-"} 1)` });
        }
        if (isWritten(top, parent, ancestors[depth - 2])) fail(top, "a member of a struct in an array is written by assigning it");
        const read = siteOf(path.length === 0 ? "elementRead$" : "leafRead$", false);
        rewrites.push({ start: top.start, end: top.end, text: slice => `${read}(${at(slice)})` });
    };

    /** Whether `node` refers to any of `names`. */
    const mentions = (node: Node, names: ReadonlySet<string>): boolean => {
        const visit = (at: Node, parent: Node | undefined): boolean => (at.type === "Identifier" && names.has(at.name) && !isName(at, parent))
            || children(at).some(child => visit(child, at));
        return visit(node, undefined);
    };

    /**
     * The reads of members of a mapped element, the parameter `name` of `callback`, as reads of their leaves of the
     * element at `at`; null where it's used otherwise, whole, written or declared again, or inside an index.
     */
    const memberSubstitutions = (callback: FunctionNode, name: string, at: string): Substitutions | null => {
        let again = false;
        declaredIn(callback.body, declared => { again = again || declared === name; });
        if (again) return null;
        const found = new Map<Node, { readonly site: string; readonly at: string; readonly path: Path }>();
        let usable = true;
        const visit = (node: Node, ancestors: readonly Node[]): void => {
            if (node.type === "Identifier" && node.name === name && !isName(node, ancestors.at(-1))) {
                const path: (string | number)[] = [];
                let top: Node = node;
                let depth = ancestors.length - 1;
                for (;;) {
                    const up = ancestors[depth];
                    if (up?.type !== "MemberExpression" || up.object !== top) break;
                    const key = up.computed ? literalKey(up.property) : up.property.type === "Identifier" ? up.property.name : null;
                    if (key === null) break;
                    path.push(key);
                    top = up;
                    depth--;
                }
                const indexed = ancestors.some((ancestor, k) => ancestor.type === "MemberExpression" && ancestor.computed && (ancestors[k + 1] ?? node) === ancestor.property);
                if (path.length === 0 || indexed || isWritten(top, ancestors[depth], ancestors[depth - 1])) usable = false;
                else found.set(top, { site: readSite("leafRead$", path), at, path });
                return;
            }
            for (const child of children(node)) visit(child, [...ancestors, node]);
        };
        visit(callback.body, []);
        return usable ? found : null;
    };

    /** What a callback returns: an arrow's expression, or a block's one `return`'s; null for any other. */
    const returned = (callback: FunctionNode): Node | null => {
        if (callback.body.type !== "BlockStatement") return callback.body;
        const [only, ...rest] = callback.body.body;
        return rest.length === 0 && only?.type === "ReturnStatement" && only.argument !== null && only.argument !== undefined ? only.argument : null;
    };

    /**
     * A whole value of an array written in the statement `statement`, `target = value`, filled straight into storage
     * where the build sees how: a map of an array, an array literal, `Array.from({ length }, f)`, each element's leaves
     * stored as they're computed. Its storage, where the length is the same and nothing it reads is the array, is the
     * array's own; else a new one, which assigning it copies in or keeps.
     */
    const wholeWrite = (target: Node, assignment: Node & { readonly type: "AssignmentExpression" }, statement: Node, structs: boolean): void => {
        const written = arrayAccess(target);
        if (written === null) return;
        const { right } = assignment;
        const arrays = new Set([...rowName === null ? [] : [rowName], ...contextName === null ? [] : [contextName], ...resourceNames, ...aliases.keys(), ...constNames]);
        const n = names.site("");
        const [source, destination, at, count, length] = ["s$", "d$", "i$", "k$", "n$"].map(base => `${base}${n}`);
        /** A store of an element at `index` of what `node` gives, its members substituted. */
        const store = (node: Node, index: string, substitutions: Substitutions): Text | null => {
            if (!structs) return slice => `${destination}[${index}] = (${textOf(node, substitutions)(slice)});`;
            const entries = flatten(node, [], substitutions);
            const site = elementStoreSite([], entries.map(entry => entry.path));
            return slice => `${site}(${destination}, ${index}, ${entries.map(entry => entry.part.text(slice)).join(", ")});`;
        };
        const assigned = (slice: Slice): string => `${slice(target.start, target.end)} = ${destination};`;
        const intoUsed = (): void => void sites.push(`function ${names.into}(s, n, inPlace) { if (inPlace && s.length === n) return s; return typeof s.leaf === "function" ? new s.constructor(new ArrayBuffer(n * s.items.stride), 0, n, s.items) : ArrayBuffer.isView(s) ? new s.constructor(n) : new ${names.array}(n); }`);
        /** The storage filled where there may be no array yet, then a new one. A map has one, so it calls the function with no test, which costs it measurably. */
        const storageOf = (count: string, inPlace: boolean): string => `${source} === null || ${source} === undefined ? [] : ${names.into}(${source}, ${count}, ${inPlace})`;
        if (right.type === "CallExpression" && right.callee.type === "MemberExpression" && !right.callee.computed && right.callee.property.type === "Identifier") {
            const [callback, ...others] = right.arguments.slice(-1);
            const fn = callback !== undefined && isFunctionNode(callback) && isSynchronous(callback) ? callback : null;
            if (fn === null || others.length > 0 || fn.params.length > 2 || !fn.params.every(parameter => parameter.type === "Identifier")) return;
            const result = returned(fn);
            if (result === null) return;
            const [element, index] = fn.params.map(parameter => parameter.type === "Identifier" ? parameter.name : "");
            const own = index === undefined ? "" : `const ${index} = ${at}; `;
            const { object } = right.callee;
            // `source.map(f)`: an element and its index each turn, the element's members its leaves.
            if (right.callee.property.name === "map" && right.arguments.length === 1 && object.type !== "Super") {
                const from = arrayAccess(object);
                const inPlace = from !== null && from.group === written.group && from.key === written.key && !mentions(fn.body, arrays);
                const substitutions = structs && element !== undefined ? memberSubstitutions(fn, element, `${source}, ${at}`) : noSubstitutions;
                if (substitutions === null) return;
                const stored = store(result, at, substitutions);
                if (stored === null) return;
                fused.add(right);
                intoUsed();
                const held = !structs && element !== undefined ? `const ${element} = ${source}[${at}]; ` : "";
                return void rewrites.push({
                    start: statement.start, end: statement.end,
                    text: slice => `{ const ${source} = ${slice(object.start, object.end)}; const ${destination} = ${names.into}(${source}, ${source}.length, ${inPlace}); `
                        + `for (let ${at} = 0; ${at} < ${source}.length; ${at}++) { ${held}${own}${stored(slice)} } ${assigned(slice)} }`,
                });
            }
            // `Array.from({ length }, f)`: an index each turn, its unused element `undefined`.
            const [shape] = right.arguments;
            if (isArrayFrom(right, body) && right.arguments.length === 2 && shape?.type === "ObjectExpression" && shape.properties.length === 1) {
                const [property] = shape.properties;
                if (property?.type !== "Property" || property.computed || property.key.type !== "Identifier" || property.key.name !== "length" || property.kind !== "init") return;
                if (element !== undefined && mentions(fn.body, new Set([element]))) return;
                const stored = store(result, at, noSubstitutions);
                if (stored === null) return;
                intoUsed();
                const inPlace = !mentions(fn.body, arrays) && !mentions(property.value, arrays);
                return void rewrites.push({
                    start: statement.start, end: statement.end,
                    text: slice => `{ const ${source} = ${slice(target.start, target.end)}; const ${length} = ${slice(property.value.start, property.value.end)}; `
                        + `const ${destination} = ${storageOf(length, inPlace)}; for (let ${at} = 0; ${at} < ${length}; ${at}++) { ${own}${stored(slice)} } ${assigned(slice)} }`,
                });
            }
            return;
        }
        // An array literal: its elements stored in turn, and its spreads' copied.
        if (right.type !== "ArrayExpression" || right.elements.some(item => item === null)) return;
        const items = right.elements.flatMap(item => item === null ? [] : [item]);
        const spreads = items.filter(item => item.type === "SpreadElement");
        const inPlace = spreads.length === 0 && !mentions(right, arrays);
        const parts = items.map((item, k) => {
            if (item.type === "SpreadElement") return { spread: `p$${n}_${k}`, node: item.argument, stored: null };
            return { spread: null, node: item, stored: store(item, spreads.length === 0 ? `${k}` : count, noSubstitutions) };
        });
        if (parts.some(part => part.spread === null && part.stored === null)) return;
        intoUsed();
        if (spreads.length > 0) {
            sites.push(`function ${names.copyInto}(d, k, s) { if (typeof d.leaf === "function" && s instanceof d.constructor && s.items === d.items) { d.views.u8.set(s.views.u8, k * d.items.stride); return k + s.length; } `
                + `if (ArrayBuffer.isView(d)) { d.set(s, k); return k + s.length; } const write = typeof d.leaf === "function" ? d.leaf([]) : null; for (const x of s) { if (write === null) d[k] = x; else write.write(d, k, x); k++; } return k; }`);
        }
        const lengthOf = spreads.length === 0 ? `${items.length}` : [...parts.flatMap(part => part.spread === null ? [] : [`${part.spread}.length`]), ...items.length > spreads.length ? [`${items.length - spreads.length}`] : []].join(" + ");
        rewrites.push({
            start: statement.start, end: statement.end,
            text: slice => {
                const held = parts.flatMap(part => part.spread === null ? [] : [`const ${part.spread} = ${slice(part.node.start, part.node.end)}; `]).join("");
                const filled = parts.map(part => part.spread !== null ? `${count} = ${names.copyInto}(${destination}, ${count}, ${part.spread});`
                    : spreads.length === 0 ? part.stored?.(slice) ?? "" : `${part.stored?.(slice) ?? ""} ${count}++;`).join(" ");
                return `{ const ${source} = ${slice(target.start, target.end)}; ${held}const ${destination} = ${storageOf(lengthOf, inPlace)}; `
                    + `${spreads.length === 0 ? "" : `let ${count} = 0; `}${filled} ${assigned(slice)} }`;
            },
        });
    };

    /**
     * Follows the value `value`, whose parent is the last of `ancestors`, within `scope`, where `rewrite` says
     * whether calls on it may be rewritten, as only the body's own can: a function's is shared by every caller.
     */
    const follow = (value: Node, ancestors: readonly Node[], found: Found, rewrite: boolean, seen: ReadonlySet<Node>): void => {
        const escape = (at: Node, why: string): void => { found.escapes.push({ at, why }); };
        const parent = ancestors.at(-1);
        const grandparent = ancestors.at(-2);
        if (parent === undefined) return escape(value, "it's used in a way the build can't follow");
        if (parent.type === "MemberExpression" && parent.object === value) {
            if (parent.computed && found.structs) return structMember(value, parent, ancestors, found, rewrite);
            if (parent.computed) {
                if (isWritten(parent, grandparent, ancestors.at(-3))) found.written = true;
                return;
            }
            const name = propertyName(parent);
            if (name === "length") {
                if (isWritten(parent, grandparent, ancestors.at(-3))) fail(parent, "an array of numbers keeps its length in a system: assign it a whole new value instead");
                return;
            }
            if (fused.has(grandparent ?? value)) return;
            if (found.structs && name !== null && grandparent?.type === "CallExpression" && grandparent.callee === parent) {
                if (lengthChanging.has(name)) fail(parent, `an array keeps its length in a system, so it has no ${name}: assign it a whole new value instead`);
                if (inPlace.has(name)) fail(parent, `an array of structs is written element by element, by index, so its ${name} isn't called in a system: assign it ${name === "sort" ? "a sorted copy" : "a changed copy"}, made with Array.from(...)`);
                // Any other method is an array's, of a copy of its elements.
                if (!rewrite) return escape(value, `it calls its ${name} inside a function the build doesn't rewrite`);
                rewrites.push({ start: value.start, end: value.end, text: slice => `${names.copy}(${slice(value.start, value.end)})` });
                return;
            }
            if (name === null || grandparent?.type !== "CallExpression" || grandparent.callee !== parent) return escape(value, `it reads its ${name ?? "member"}, which may keep it`);
            if (lengthChanging.has(name)) fail(parent, `an array of numbers keeps its length in a system, so it has no ${name}: assign it a whole new value instead`);
            if (missing.has(name)) fail(parent, `an array of numbers in a system has no ${name}: spread it into an array first`);
            if (inPlace.has(name)) {
                found.written = true;
                // A typed array sorts numerically without a comparison, an array by text.
                if (name === "sort" && grandparent.arguments.length === 0) {
                    if (!rewrite) return void found.escapes.push({ at: value, why: "it's sorted without a comparison inside a function the build doesn't rewrite", instead: "give its sort a comparison" });
                    rewrites.push({ start: grandparent.start, end: grandparent.end, text: slice => `${names.array}.prototype.sort.call(${slice(value.start, value.end)})` });
                }
                return;
            }
            const passes = reading.get(name);
            if (fresh.has(name) || passes !== undefined) {
                const position = fresh.has(name) ? (name === "map" || name === "filter" ? 2 : -1) : passes ?? -1;
                const keeps = grandparent.arguments.some(argument => isFunctionNode(argument) && position >= 0 && argument.params.length > position);
                if (keeps) return escape(value, `its ${name} passes it to a function, which may keep it`);
            }
            if (passes !== undefined) return;
            if (fresh.has(name)) {
                if (!rewrite) return escape(value, `its ${name} gives a typed array inside a function the build doesn't rewrite`);
                const { arguments: given } = grandparent;
                const rest = (slice: Slice): string => given.map(argument => `, ${slice(argument.start, argument.end)}`).join("");
                // A map's callback takes no array, so it's called in a loop of its own, much faster than an array's map of a typed array.
                const mapped = name === "map" && given.length === 1 && given[0].type !== "SpreadElement";
                rewrites.push({
                    start: grandparent.start,
                    end: grandparent.end,
                    text: slice => mapped ? `${names.map}(${slice(value.start, value.end)}${rest(slice)})` : `${names.array}.prototype.${name}.call(${slice(value.start, value.end)}${rest(slice)})`,
                });
                maps = maps || mapped;
                return;
            }
            if (iterating.has(name)) {
                const loop = ancestors.at(-3);
                if (loop?.type === "ForOfStatement" && loop.right === grandparent) return;
                return escape(value, `its ${name} iterates it past the loop the build sees`);
            }
            return escape(value, `it calls its ${name}, which may keep it`);
        }
        // A whole value written replaces it, holding no view: filled straight into storage where the build sees how.
        if (parent.type === "AssignmentExpression" && parent.left === value && parent.operator === "=") {
            if (rewrite && grandparent?.type === "ExpressionStatement") wholeWrite(value, parent, grandparent, found.structs);
            return;
        }
        if (parent.type === "ForOfStatement" && parent.right === value) return;
        if (parent.type === "SpreadElement" && (grandparent?.type === "ArrayExpression" || grandparent?.type === "CallExpression" || grandparent?.type === "NewExpression")) return;
        if (isTested(value, parent)) return;
        if (parent.type === "AssignmentExpression" && parent.right === value && parent.operator === "=" && arrayAccess(parent.left) !== null) return;
        if ((parent.type === "ConditionalExpression" && parent.test !== value) || parent.type === "LogicalExpression"
            || (parent.type === "SequenceExpression" && parent.expressions.at(-1) === value)) {
            return follow(parent, ancestors.slice(0, -1), found, rewrite, seen);
        }
        if (parent.type === "ChainExpression") return follow(parent, ancestors.slice(0, -1), found, rewrite, seen);
        if (parent.type === "VariableDeclarator" && parent.init === value && parent.id.type === "Identifier" && isConst(ancestors.at(-2))) {
            const name = parent.id.name;
            const scope = functionAround(ancestors);
            if (scope === undefined || !isFunctionNode(scope)) return escape(value, "it's bound outside a function");
            const count = new Map<string, number>();
            declaredIn(scope.body, declaredName => count.set(declaredName, (count.get(declaredName) ?? 0) + 1));
            if (count.get(name) !== 1 || scope.params.some(parameter => patternNames(parameter).includes(name))) return escape(value, `${name} is declared again`);
            if (found.structs) structNames.add(name);
            constNames.add(name);
            return followName(name, scope, found, rewrite, seen, parent.id, value);
        }
        if (parent.type === "CallExpression" && parent.callee !== value) {
            const position = parent.arguments.findIndex(argument => argument === value);
            // Each element is read once, a struct's as a copy: what `Array.from` gives is a copy in itself.
            if (position === 0 && isArrayFrom(parent, ancestors[0])) return;
            const callee = parent.callee.type === "Identifier" && isModuleName(parent.callee.name) ? functionOf(module, parent.callee.name) : undefined;
            if (callee === undefined || position < 0) return escape(value, "it's passed to a function the build can't follow");
            // A function's own code isn't rewritten, so it would read an array of structs' members as written.
            if (found.structs) return escape(value, "it's passed to a function, whose reads of its members the build doesn't rewrite");
            const result = followCallee(callee, position, seen);
            if (result.written) found.written = true;
            const [first] = result.escapes;
            if (first !== undefined) found.escapes.push({ ...first, at: value, why: `it's passed to ${parent.callee.type === "Identifier" ? parent.callee.name : "a function"}, where ${first.why}` });
            return;
        }
        return escape(value, "it may be kept past the system's run");
    };

    /** Whether `fn`, a child of `parent` in the function `root`, is called only before the call it's passed to returns. */
    const isPassing = (fn: Node, parent: Node, root: Node | undefined): boolean => isImmediate(fn, parent) || (isArrayFrom(parent, root) && parent.arguments[1] === fn && isSynchronous(fn));

    /**
     * Follows each reference to `name` that `scope` declares once, at `declaration`. One in a function inside its scope,
     * which may run after it, escapes where `held`, the value it's declared with, is, so it's copied before the run ends.
     */
    const followName = (name: string, scope: Node, found: Found, rewrite: boolean, seen: ReadonlySet<Node>, declaration: Node, held?: Node): void => {
        const visit = (node: Node, ancestors: Node[], inner: boolean): void => {
            if (node.type === "Identifier" && node !== declaration && node.name === name && !isName(node, ancestors.at(-1))) {
                if (inner) found.escapes.push({ at: held ?? node, why: "a function inside the system holds it, which may run after it" });
                else follow(node, ancestors, found, rewrite, seen);
            }
            ancestors.push(node);
            for (const child of children(node)) visit(child, ancestors, inner || (isFunction(child) && !isPassing(child, node, ancestors[0])));
            ancestors.pop();
        };
        const body = isFunctionNode(scope) ? scope.body : scope;
        visit(body, [...parents.get(body) ?? []], false);
    };

    /** What a module function does with an array passed as its parameter at `position`. */
    const followCallee = (callee: Node, position: number, seen: ReadonlySet<Node>): Found => {
        const known = callees.get(callee)?.get(position);
        if (known !== undefined) return known;
        const found: Found = { written: false, escapes: [], structs: false };
        if (!isFunctionNode(callee) || seen.has(callee)) {
            found.escapes.push({ at: callee, why: "the build doesn't follow it" });
            return found;
        }
        const parameter = callee.params[position];
        if (parameter?.type !== "Identifier") {
            found.escapes.push({ at: callee, why: "its parameter isn't a name" });
            return found;
        }
        const names = new Map<string, number>();
        declaredIn(callee.body, name => names.set(name, (names.get(name) ?? 0) + 1));
        let reassigned = false;
        const check = (node: Node): void => {
            if ((node.type === "AssignmentExpression" && node.left.type === "Identifier" && node.left.name === parameter.name)
                || (node.type === "UpdateExpression" && node.argument.type === "Identifier" && node.argument.name === parameter.name)) reassigned = true;
            for (const child of children(node)) check(child);
        };
        check(callee.body);
        if (names.has(parameter.name) || reassigned || callee.params.filter(other => other.type === "Identifier" && other.name === parameter.name).length > 1) {
            found.escapes.push({ at: callee, why: "its parameter is declared again or assigned" });
            return found;
        }
        const byPosition = callees.get(callee) ?? new Map<number, Found>();
        callees.set(callee, byPosition);
        byPosition.set(position, found);
        const within = new Set(seen).add(callee);
        const calleeParents = ancestorsIn(callee);
        const visit = (node: Node, inner: boolean): void => {
            if (node.type === "Identifier" && node !== parameter && node.name === parameter.name && !isName(node, calleeParents.get(node)?.at(-1))) {
                if (inner) found.escapes.push({ at: node, why: "a function inside it holds it, which may run after it" });
                else follow(node, calleeParents.get(node) ?? [], found, false, within);
            }
            for (const child of children(node)) visit(child, inner || (isFunction(child) && !isPassing(child, node, callee)));
        };
        visit(callee.body, false);
        return found;
    };

    /** The group and key of an access of an array, `row[key]` or `resources[key]`; null for any other node. */
    const arrayAccess = (node: Node): { readonly group: Group; readonly key: string } | null => {
        if (node.type !== "MemberExpression" || !node.computed) return null;
        const group = groupOf(node.object);
        const key = group === null ? null : keyOf(node.property);
        return group === null || key === null || !isArray(key) ? null : { group, key };
    };

    const record = (group: Group, key: string, found: Found): void => {
        if (found.written) uses[group].add(key);
        for (const escaped of found.escapes) escapes.push({ ...escaped, group, key, structs: found.structs });
    };
    const visit = (node: Node): void => {
        const access = arrayAccess(node);
        if (access !== null) {
            const found: Found = { written: false, escapes: [], structs: kindOf(access.key) === "structs" };
            follow(node, parents.get(node) ?? [], found, true, new Set());
            record(access.group, access.key, found);
        }
        for (const child of children(node)) visit(child);
    };
    visit(body.body);
    for (const [name, alias] of aliases) {
        const found: Found = { written: false, escapes: [], structs: kindOf(alias.key) === "structs" };
        followName(name, alias.scope, found, true, new Set(), alias.declaration);
        record(alias.group, alias.key, found);
    }
    return { ...uses, escapes, rewrites, maps, sites };
};

/** Whether a function has run once a call of it returns: an async one or a generator may run on after. */
const isSynchronous = (fn: Node): boolean => !("async" in fn && fn.async === true) && !("generator" in fn && fn.generator === true);

/** Whether `fn`, a child of `parent`, is a callback an array's method calls before it returns, holding nothing after. */
const isImmediate = (fn: Node, parent: Node): boolean => {
    if (parent.type !== "CallExpression" || parent.callee === fn || !isSynchronous(fn)) return false;
    const name = propertyName(parent.callee);
    return name !== null && (reading.has(name) || fresh.has(name) || name === "sort");
};

/** A path in an array's element: its members' names and tuples' indexes. */
type Path = readonly (string | number)[];

/** An object or array literal holding `values` at `paths`, as JS: what a whole value written at them would be. */
const literalOf = (paths: readonly Path[], values: readonly string[]): string => {
    const only = paths[0];
    if (paths.length === 1 && only !== undefined && only.length === 0) return values[0] ?? "undefined";
    const keys = [...new Set(paths.map(path => path[0]))];
    const of = (key: string | number | undefined): string => literalOf(paths.flatMap(path => path[0] === key ? [path.slice(1)] : []), values.filter((_, k) => paths[k]?.[0] === key));
    if (keys.every(key => typeof key === "number")) return `[${keys.map(of).join(", ")}]`;
    return `{ ${keys.map(key => `${JSON.stringify(key)}: ${of(key)}`).join(", ")} }`;
};

const binaryOperators: ReadonlySet<string> = new Set(["+", "-", "*", "/", "%", "**", "<<", ">>", ">>>", "&", "|", "^"]);
const isBinaryOperator = (operator: string): boolean => binaryOperators.has(operator);

const isConst = (node: Node | undefined): boolean => node?.type === "VariableDeclaration" && node.kind === "const";

/** A function declaration with a name, which `export default` may leave out. */
const isNamed = (node: FunctionDeclaration | MaybeNamedFunctionDeclaration): node is FunctionDeclaration => node.id !== null;

/** The function a module-scope binding holds: a function declaration, or a `const` initialized by one. */
const functionOf = (module: ModuleScope, name: string): Node | undefined => {
    const binding = module.get(name);
    if (binding?.kind === "function") return isNamed(binding.node) ? binding.node : undefined;
    if (binding?.kind === "const" && isFunction(binding.init)) return binding.init;
    return undefined;
};

/**
 * The rewrites that keep a body's arrays inside its run: each escape of a value it only reads wraps the value in
 * `copy`, a function giving an array of a typed array's elements; an escape of one it may write fails the build.
 */
export const escapeRewrites = (uses: ArrayUses, writes: (group: Group, key: string) => boolean, copy: string): readonly Rewrite[] => {
    const rewrites = [...uses.rewrites];
    /** The ranges copied: one may escape twice, as `a ?? b` of two arrays, or a shorthand property, its key and its value. */
    const copied = new Set<string>();
    for (const { at, group, key, why, structs, instead } of uses.escapes) {
        if (writes(group, key)) fail(at, `this system writes ${key}, an array of ${structs ? "structs" : "numbers"} its body holds as its storage, valid only while it runs, and ${why}: ${instead ?? "copy it with Array.from(...) to keep it"}`);
        const range = `${at.start} ${at.end}`;
        if (copied.has(range)) continue;
        copied.add(range);
        rewrites.push({ start: at.start, end: at.end, text: slice => `${copy}(${slice(at.start, at.end)})` });
    }
    return rewrites;
};

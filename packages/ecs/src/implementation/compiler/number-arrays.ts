// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { FunctionDeclaration, MaybeNamedFunctionDeclaration, Node, Pattern } from 'estree';
import { children, declaredIn, isFunction, patternNames } from './estree.js';
import { fail } from './failure.js';
import type { ModuleScope } from './module-scope.js';
import type { ArrayKind } from './augmentations.js';

// Arrays of numbers in system bodies (design.md, "An array's storage"): a body is given a view of an array's elements,
// valid while it runs. The build follows each value it's given through its row or resources, and the `const`s and
// parameters of the module's functions it's passed to: a use that keeps it inside the run reads the view itself; one
// that may keep it past the run is an escape, given a copy, an array, where the body only reads the value, and failing
// the build where the body may write its elements, as the view it holds is its storage.

/** A replacement of the code from `start` to `end`, written from the code with the replacements inside it made. */
export type Rewrite = { readonly start: number; readonly end: number; readonly text: (slice: (start: number, end: number) => string) => string };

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

/** The function a module's rewrites call to map a typed array into an array, by its name. */
export const mapFunction = (name: string): string =>
    `function ${name}(values, f) { const length = values.length; const mapped = new Array(length); for (let i = 0; i < length; i++) mapped[i] = f(values[i], i); return mapped; }`;

type Escape = { readonly at: Node; readonly group: Group; readonly key: string; readonly why: string };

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

/** Whether `member` is written: assigned, updated or deleted, where `ancestors` ends with its parent. */
const isWritten = (member: Node, parent: Node | undefined): boolean =>
    (parent?.type === "AssignmentExpression" && parent.left === member) || parent?.type === "UpdateExpression"
    || (parent?.type === "UnaryExpression" && parent.operator === "delete")
    || ((parent?.type === "ForOfStatement" || parent?.type === "ForInStatement") && parent.left === member)
    || parent?.type === "ArrayPattern" || parent?.type === "AssignmentPattern" || parent?.type === "RestElement"
    || (parent?.type === "Property" && parent.value === member);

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
    /** The names of the module's functions the rewrites call: mapping, copying, and each site's of a struct's member. */
    names: { readonly map: string; readonly copy: string; readonly site: (base: string) => string },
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
    /** Names bound to a value of an array, by its group and key, with the function declaring them. */
    const aliases = new Map<string, { readonly group: Group; readonly key: string; readonly scope: Node }>();
    /** Binds the names a pattern destructures by array keys, from a value of `group`. */
    const destructure = (pattern: Pattern, group: Group, scope: Node): void => {
        if (pattern.type !== "ObjectPattern") return;
        for (const property of pattern.properties) {
            if (property.type !== "Property" || !property.computed) continue;
            const key = keyOf(property.key);
            if (key === null || !isArray(key)) continue;
            const value = property.value.type === "AssignmentPattern" ? property.value.left : property.value;
            if (value.type === "Identifier" && isSteady(value.name)) aliases.set(value.name, { group, key, scope });
            else escapes.push({ at: property, group, key, why: "it's destructured into something other than a name" });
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

    /** What following a value found: whether it may write elements, and where it escapes, if it does. */
    type Found = { written: boolean; escape: { readonly at: Node; readonly why: string } | null; readonly structs: boolean };

    /** By function and parameter position: what a call passing an array there does with it, once followed. */
    const callees = new Map<Node, Map<number, Found>>();

    /** Whether a node is computed only from names and literals, so it reads the same each time and changes nothing. */
    const simple = (node: Node): boolean => node.type === "Identifier" || node.type === "Literal"
        || (node.type === "MemberExpression" && simple(node.object) && (!node.computed || simple(node.property)));

    /**
     * A member of an array of structs at an index, `value[index].a.b`, its path literal keys: a read of it a call of
     * its site's read, a copy where it isn't a leaf, and an assignment of it a call of its site's write, of that leaf
     * alone; each site's leaf made once for the array's element layout, at its first call.
     */
    const structMember = (value: Node, element: Node & { readonly type: "MemberExpression" }, ancestors: readonly Node[], found: Found, rewrite: boolean): void => {
        if (!rewrite) return void (found.escape ??= { at: value, why: "its members are read inside a function the build doesn't rewrite" });
        const path: (string | number)[] = [];
        let top: Node = element;
        let depth = ancestors.length - 1;
        for (;;) {
            const up = ancestors[depth - 1];
            if (up?.type !== "MemberExpression" || up.object !== top) break;
            if (!up.computed && up.property.type === "Identifier") path.push(up.property.name);
            else if (up.computed && up.property.type === "Literal" && (typeof up.property.value === "number" || typeof up.property.value === "string")) path.push(up.property.value);
            else {
                if (isWritten(up, ancestors[depth - 2])) fail(up, "a member of a struct in an array is written by its name or a literal index");
                break;
            }
            top = up;
            depth--;
        }
        const parent = ancestors[depth - 1];
        const index = element.property;
        const member = path.map(key => `[${JSON.stringify(key)}]`).join("");
        /** A site's function: its leaf, made once for the array's element layout, else, for an array that isn't one of structs, as written. */
        const siteOf = (base: string, write: boolean): string => {
            const name = names.site(base);
            const leaf = `let l = ${name}.l; if (l === undefined || l.items !== v.items) l = ${name}.l = v.leaf(${JSON.stringify(path)});`;
            sites.push(write
                ? `function ${name}(v, i, x) { if (typeof v?.leaf !== "function") return v[i]${member} = x; ${leaf} return l.write(v, i, x); }`
                : `function ${name}(v, i) { if (typeof v?.leaf !== "function") return v[i]${member}; ${leaf} return l.read(v, i); }`);
            return name;
        };
        const at = (slice: (start: number, end: number) => string): string => `${slice(value.start, value.end)}, ${slice(index.start, index.end)}`;
        if (parent?.type === "AssignmentExpression" && parent.left === top) {
            found.written = true;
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
        if (isWritten(top, parent)) fail(top, "a member of a struct in an array is written by assigning it");
        const read = siteOf(path.length === 0 ? "elementRead$" : "leafRead$", false);
        rewrites.push({ start: top.start, end: top.end, text: slice => `${read}(${at(slice)})` });
    };

    /**
     * Follows the value `value`, whose parent is the last of `ancestors`, within `scope`, where `rewrite` says
     * whether calls on it may be rewritten, as only the body's own can: a function's is shared by every caller.
     */
    const follow = (value: Node, ancestors: readonly Node[], found: Found, rewrite: boolean, seen: ReadonlySet<Node>): void => {
        const escape = (at: Node, why: string): void => { found.escape ??= { at, why }; };
        const parent = ancestors.at(-1);
        const grandparent = ancestors.at(-2);
        if (parent === undefined) return escape(value, "it's used in a way the build can't follow");
        if (parent.type === "MemberExpression" && parent.object === value) {
            if (parent.computed && found.structs) return structMember(value, parent, ancestors, found, rewrite);
            if (parent.computed) {
                if (isWritten(parent, grandparent)) found.written = true;
                return;
            }
            const name = propertyName(parent);
            if (name === "length") {
                if (isWritten(parent, grandparent)) fail(parent, "an array of numbers keeps its length in a system: assign it a whole new value instead");
                return;
            }
            if (found.structs && name !== null && grandparent?.type === "CallExpression" && grandparent.callee === parent) {
                if (lengthChanging.has(name)) fail(parent, `an array keeps its length in a system, so it has no ${name}: assign it a whole new value instead`);
                if (inPlace.has(name)) fail(parent, `an array of structs is written element by element, by index, so its ${name} isn't called in a system`);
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
                    if (!rewrite) return escape(value, "it's sorted without a comparison inside a function the build doesn't rewrite");
                    rewrites.push({ start: grandparent.start, end: grandparent.end, text: slice => `Array.prototype.sort.call(${slice(value.start, value.end)})` });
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
                const rest = (slice: (start: number, end: number) => string): string => given.length === 0 ? "" : `, ${slice(given[0].start, given[given.length - 1].end)}`;
                // A map's callback takes no array, so it's called in a loop of its own, much faster than an array's map of a typed array.
                const mapped = name === "map" && given.length === 1 && given[0].type !== "SpreadElement";
                rewrites.push({
                    start: grandparent.start,
                    end: grandparent.end,
                    text: slice => mapped ? `${names.map}(${slice(value.start, value.end)}${rest(slice)})` : `Array.prototype.${name}.call(${slice(value.start, value.end)}${rest(slice)})`,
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
        // A whole value written replaces it, holding no view.
        if (parent.type === "AssignmentExpression" && parent.left === value && parent.operator === "=") return;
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
            return followName(name, scope, found, rewrite, seen, parent.id);
        }
        if (parent.type === "CallExpression" && parent.callee !== value) {
            const position = parent.arguments.findIndex(argument => argument === value);
            const callee = parent.callee.type === "Identifier" && isModuleName(parent.callee.name) ? functionOf(module, parent.callee.name) : undefined;
            if (callee === undefined || position < 0) return escape(value, "it's passed to a function the build can't follow");
            // A function's own code isn't rewritten, so it would read an array of structs' members as written.
            if (found.structs) return escape(value, "it's passed to a function, whose reads of its members the build doesn't rewrite");
            const result = followCallee(callee, position, seen);
            if (result.written) found.written = true;
            if (result.escape !== null) return escape(value, `it's passed to ${parent.callee.type === "Identifier" ? parent.callee.name : "a function"}, where ${result.escape.why}`);
            return;
        }
        return escape(value, "it may be kept past the system's run");
    };

    /** Follows each reference to `name` that `scope` declares once, starting at `declaration`. */
    const followName = (name: string, scope: Node, found: Found, rewrite: boolean, seen: ReadonlySet<Node>, declaration: Node | null): void => {
        const visit = (node: Node, ancestors: Node[], inner: boolean): void => {
            if (node.type === "Identifier" && node !== declaration && node.name === name && !isName(node, ancestors.at(-1))) {
                // A function inside its scope may run after it, holding the value.
                if (inner) found.escape ??= { at: node, why: "a function inside the system holds it, which may run after it" };
                else follow(node, ancestors, found, rewrite, seen);
            }
            ancestors.push(node);
            for (const child of children(node)) visit(child, ancestors, inner || (isFunction(child) && !isImmediate(child, node)));
            ancestors.pop();
        };
        const body = isFunctionNode(scope) ? scope.body : scope;
        visit(body, [...parents.get(body) ?? []], false);
    };

    /** What a module function does with an array passed as its parameter at `position`. */
    const followCallee = (callee: Node, position: number, seen: ReadonlySet<Node>): Found => {
        const known = callees.get(callee)?.get(position);
        if (known !== undefined) return known;
        const found: Found = { written: false, escape: null, structs: false };
        if (!isFunctionNode(callee) || seen.has(callee)) {
            found.escape = { at: callee, why: "the build doesn't follow it" };
            return found;
        }
        const parameter = callee.params[position];
        if (parameter?.type !== "Identifier") {
            found.escape = { at: callee, why: "its parameter isn't a name" };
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
            found.escape = { at: callee, why: "its parameter is declared again or assigned" };
            return found;
        }
        const byPosition = callees.get(callee) ?? new Map<number, Found>();
        callees.set(callee, byPosition);
        byPosition.set(position, found);
        const within = new Set(seen).add(callee);
        const calleeParents = ancestorsIn(callee);
        const visit = (node: Node, inner: boolean): void => {
            if (node.type === "Identifier" && node !== parameter && node.name === parameter.name && !isName(node, calleeParents.get(node)?.at(-1))) {
                if (inner) found.escape ??= { at: node, why: "a function inside it holds it, which may run after it" };
                else follow(node, calleeParents.get(node) ?? [], found, false, within);
            }
            for (const child of children(node)) visit(child, inner || (isFunction(child) && !isImmediate(child, node)));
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
        if (found.escape !== null) escapes.push({ at: found.escape.at, group, key, why: found.escape.why });
    };
    const visit = (node: Node): void => {
        const access = arrayAccess(node);
        if (access !== null) {
            const found: Found = { written: false, escape: null, structs: kindOf(access.key) === "structs" };
            follow(node, parents.get(node) ?? [], found, true, new Set());
            record(access.group, access.key, found);
        }
        for (const child of children(node)) visit(child);
    };
    visit(body.body);
    for (const [name, alias] of aliases) {
        const found: Found = { written: false, escape: null, structs: kindOf(alias.key) === "structs" };
        followName(name, alias.scope, found, true, new Set(), null);
        record(alias.group, alias.key, found);
    }
    return { ...uses, escapes, rewrites, maps, sites };
};

/** Whether `fn`, a child of `parent`, is a callback an array's method calls before it returns, holding nothing after. */
const isImmediate = (fn: Node, parent: Node): boolean => {
    if (parent.type !== "CallExpression" || parent.callee === fn) return false;
    const name = propertyName(parent.callee);
    return name !== null && (reading.has(name) || fresh.has(name) || name === "sort");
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
    for (const { at, group, key, why } of uses.escapes) {
        if (writes(group, key)) fail(at, `this system writes ${key}, an array of numbers its body holds as its storage, valid only while it runs, and ${why}: copy it with Array.from(...) to keep it`);
        rewrites.push({ start: at.start, end: at.end, text: slice => `${copy}(${slice(at.start, at.end)})` });
    }
    return rewrites;
};

/**
 * Applies the rewrites inside `start` to `end` of `code`, each outermost one once, with those inside it applied to its
 * text: of two with the same range, the later is outside the earlier, as an escape's copy wraps a member's read.
 */
export const sliceWith = (code: string, rewrites: readonly Rewrite[]): ((start: number, end: number) => string) => {
    /** Whether `inner` lies inside `outer`. */
    const inside = (inner: Rewrite, outer: Rewrite): boolean => outer.start <= inner.start && inner.end <= outer.end
        && (outer.start < inner.start || inner.end < outer.end || rewrites.indexOf(inner) < rewrites.indexOf(outer));
    const sliceOf = (within: Rewrite | null) => (start: number, end: number): string => {
        const candidates = rewrites.filter(rewrite => rewrite !== within && rewrite.start >= start && rewrite.end <= end && (within === null || inside(rewrite, within)));
        const outer = candidates.filter(rewrite => !candidates.some(other => other !== rewrite && inside(rewrite, other)));
        let text = code.slice(start, end);
        for (const rewrite of [...outer].sort((a, b) => b.start - a.start)) text = text.slice(0, rewrite.start - start) + rewrite.text(sliceOf(rewrite)) + text.slice(rewrite.end - start);
        return text;
    };
    return sliceOf(null);
};

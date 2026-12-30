// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from '../../interface/schema/schema.js';
import type { ArrayKind } from './augmentations.js';
import type { ArrayExpression, Expression, Node, ObjectExpression } from 'estree';
import { children } from './estree.js';
import { resolveBinding, resolveExport, type Link, type Resolved } from './link.js';
import type { Module, ModuleBinding } from './module-scope.js';
import { followQuery } from './queries.js';

/** The keys a list names, each as an expression of the kernel's module; or why the node isn't a list the compiler can read. */
export type ListNames = readonly string[] | { readonly error: string };

/**
 * A key the kernel's module doesn't bind, which its compiled module imports as `local`: the export `imported` of the
 * module at `file`, which defines it.
 */
export type KeyImport = { readonly local: string; readonly file: string; readonly imported: string };

/**
 * How a kernel reads its lists of keys, wherever they are declared, in the scope of the module naming them: the
 * kernel's, or a helper's it inlines. Keys are named by expressions of the kernel's module.
 */
export type Lists = {
    /**
     * The keys a list names: an array literal of `module`'s module-scope identifiers, which may spread others, or a
     * constant, of `module` or imported through any re-exports and namespaces, holding an array literal, itself or in
     * a field of an object literal, at any depth.
     * A key `module` doesn't define in the kernel's module, or that another module's list names, is named by the
     * kernel's binding of the same definition, else by the kernel's list itself, as `List[k]`, `k` counting what the
     * list spreads, else by an import of its
     * definition (`imports`).
     */
    readonly names: (node: Node, module?: Module) => ListNames;
    /**
     * What a command's component argument names in `module`: a list, or one key by the expression the kernel's module
     * names it with. A name is one key when its definition is a call of the global `Symbol`, identified or not, or a
     * literal, which registration rejects for not being a symbol. A name defined in a module the build can't read, such
     * as a package external to it, is taken as a key, and registration rejects a list there. Anything else fails with
     * the reason.
     */
    readonly component: (node: Node, module?: Module) => Named;
    /**
     * The components a query requires, its `with` and what its `where` names, and those it excludes, its `not`, as
     * `followQuery` reads it, each named as `names` names keys; or why it can't read them. A `where` is only named.
     */
    readonly query: (node: Node, module?: Module) => QueryNames;
    /** The expression the kernel's module names the key `module` binds as `name` with, or why it can't name it. */
    readonly key: (name: string, module: Module) => string | { readonly error: string };
    /** The keys the kernel names that its module doesn't bind, which its compiled module imports. */
    readonly imports: () => readonly KeyImport[];
    /** The schema of the component or resource a key the kernel names declares; undefined for one the build can't read. */
    readonly schema: (name: string) => Schema | undefined;
    /** Whether a key the kernel names is of a type that isn't data, as its declaration's module says, so it's stored as an object. */
    readonly object: (name: string) => boolean;
    /** The binding its own module gives a key the kernel names, or null where it can't be followed. */
    readonly bindingOf: (name: string) => string | null;
    /** The kind of array a key the kernel names is, as its declaration's module says; undefined for any other key. */
    readonly array: (name: string) => ArrayKind | undefined;
    /** Whether the component the kernel's module names `name` is declared `shared`, read through the build from the module declaring it. */
    readonly shared: (name: string) => boolean;
    /**
     * The operator the resource the kernel's module names `name` reduces with, its declaration's `reduce` trait, read
     * through the build from the module declaring it, undefined where the build can't read one, and that module's file;
     * null for a name the module doesn't bind.
     */
    readonly reduction: (name: string) => { readonly operator: string | undefined; readonly file: string } | null;
};

/** A query's keys by part, or why the compiler can't read them. */
export type QueryNames = { readonly with: readonly string[]; readonly not: readonly string[]; readonly where: readonly string[] } | { readonly error: string };

/** What a command's component argument names, or why the compiler can't tell. */
export type Named = { readonly kind: "list" } | { readonly kind: "key"; readonly name: string } | { readonly kind: "error"; readonly error: string };

/** A list's array literal, the module it's written in, and how the kernel's module refers to it. */
type Found = { readonly literal: ArrayExpression; readonly module: Module; readonly reference: string };

/** What a name is defined as: a list, a key by its definition's identity (null where the build can't read it), or why it's neither. */
type Followed = Found | { readonly key: string | null } | { readonly error: string };

/** Whether a name may be one key as well as a list, which words the reasons it's neither. */
type Wanted = "list" | "either";

/** A call of the global `Symbol` in `module`. */
const isSymbolCall = (node: Expression, module: Module): boolean =>
    node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "Symbol" && !module.bindings.has("Symbol");

/** A key's definition: `Symbol(...)`, as the plugin identifies it, `identify$(Symbol(...), id)`, or a literal. */
const isKey = (node: Expression, module: Module): boolean => {
    if (node.type === "Literal") return !("regex" in node);
    if (isSymbolCall(node, module)) return true;
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || !/^identify\$\d*$/.test(node.callee.name)) return false;
    const [symbol] = node.arguments;
    return module.bindings.get(node.callee.name)?.kind === "function" && symbol !== undefined && symbol.type !== "SpreadElement" && isSymbolCall(symbol, module);
};

/** A list's literal as the plugin gives it an index, `archetype$([...])` with its appended function: the literal, else null. */
const indexedList = (node: Expression, module: Module): ArrayExpression | null => {
    if (node.type !== "CallExpression" || node.arguments.length !== 1 || node.callee.type !== "Identifier" || !/^archetype\$\d*$/.test(node.callee.name)) return null;
    const [list] = node.arguments;
    return module.bindings.get(node.callee.name)?.kind === "function" && list.type === "ArrayExpression" ? list : null;
};

const fileOf = (module: Module, kernel: Module): string => module === kernel ? "this module" : module.file;

/** Follows a binding to the array literal or key its constant holds, through imports and constants naming another. */
const follow = (name: string, binding: ModuleBinding, module: Module, kernel: Module, link: Link | null, reference: string, wanted: Wanted, seen: Set<string>): Followed => {
    const identity = `${module.file}\0${name}`;
    if (seen.has(identity)) return { error: `${reference} refers to itself` };
    seen.add(identity);
    const unread = wanted === "list" ? "the compiler can't read its components" : "the compiler can't tell whether it's a key or a list";
    switch (binding.kind) {
        case "const": {
            const { init } = binding;
            if (init.type === "ArrayExpression") return { literal: init, module, reference };
            const indexed = indexedList(init, module);
            if (indexed !== null) return { literal: indexed, module, reference };
            const named = placeOf(init, module, link, seen);
            if (named !== null) return followPlace(named, kernel, link, reference, wanted, seen);
            if (isKey(init, module)) return { key: identity };
            const declare = wanted === "list" ? "declare it as an array literal, `as const`" : "declare a key as Symbol(...), or a list as an array literal, `as const`";
            return { error: `${reference} is computed when ${fileOf(module, kernel)} runs, so ${unread}; ${declare}` };
        }
        case "import": case "importNamespace":
            // Without a linker nothing imported can be read, so a name that may be one key is taken as one.
            if (link === null) return wanted === "list" ? { error: `${reference} is imported, and this build doesn't link imports` } : { key: null };
            return followResolved(resolveBinding(link, module, name, binding), kernel, link, reference, wanted, seen);
        case "function": case "other":
            return { error: `${reference} isn't a module-scope const, so ${unread}` };
    }
};

const followResolved = (resolved: Resolved, kernel: Module, link: Link | null, reference: string, wanted: Wanted, seen: Set<string>): Followed => {
    switch (resolved.kind) {
        case "error": return wanted === "either" && resolved.cause === "unreadable" ? { key: null } : { error: resolved.error };
        case "namespace": return { error: `${reference} is a module namespace, not ${wanted === "list" ? "a list of components" : "a key or a list of components"}` };
        case "binding": return follow(resolved.name, resolved.binding, resolved.module, kernel, link, reference, wanted, seen);
    }
};

/** The names of a member chain of identifiers, `A.B.C`, outermost first; null for any other node. */
const chain = (node: Node): readonly string[] | null => {
    if (node.type === "Identifier") return [node.name];
    if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
    const object = chain(node.object);
    return object === null ? null : [...object, node.property.name];
};

/**
 * What a member chain has reached: a definition, a namespace, or a field of an object literal; or why it reached
 * nothing: `absent` for a field its object doesn't have, `unlinked` where the build doesn't link imports, and
 * `unreadable` for what is computed when its module runs.
 */
type Place = Resolved | { readonly kind: "field"; readonly node: Expression; readonly module: Module } | { readonly kind: "absent" | "unlinked" | "unreadable" };

const unreadable: Place = { kind: "unreadable" };

const isExpression = (node: Node): node is Expression => node.type !== "ObjectPattern" && node.type !== "ArrayPattern" && node.type !== "RestElement" && node.type !== "AssignmentPattern";

/** The field `member` of an object literal, its last one winning, as in JavaScript, those it spreads among them. */
const fieldOf = (object: ObjectExpression, module: Module, member: string, link: Link | null, seen: Set<string>): Place => {
    for (const property of [...object.properties].reverse()) {
        if (property.type === "SpreadElement") {
            const spread = memberOfNode(property.argument, module, member, link, seen);
            if (spread.kind === "absent" || (spread.kind === "error" && spread.cause === "missing")) continue;
            return spread;
        }
        const { key } = property;
        const name = !property.computed && key.type === "Identifier" ? key.name : key.type === "Literal" ? String(key.value) : null;
        // A key computed when the module runs may be this one.
        if (name === null) return unreadable;
        if (name === member) return property.kind === "init" && !property.method && isExpression(property.value) ? { kind: "field", node: property.value, module } : unreadable;
    }
    return { kind: "absent" };
};

const memberOfNode = (node: Expression, module: Module, member: string, link: Link | null, seen: Set<string>): Place => {
    if (node.type === "ObjectExpression") return fieldOf(node, module, member, link, seen);
    const identity = `${module.file}\0${node.start}\0${member}`;
    if (seen.has(identity)) return unreadable;
    seen.add(identity);
    const place = placeOf(node, module, link, seen);
    return place === null ? unreadable : memberOf(place, member, link, seen);
};

const memberOf = (place: Place, member: string, link: Link | null, seen: Set<string>): Place => {
    switch (place.kind) {
        case "namespace": return link === null ? { kind: "unlinked" } : resolveExport(link, place.file, member);
        case "binding": return place.binding.kind === "const" && !place.module.changed.has(place.name) ? memberOfNode(place.binding.init, place.module, member, link, seen) : unreadable;
        case "field": return memberOfNode(place.node, place.module, member, link, seen);
        default: return place;
    }
};

/** What an identifier or a member chain of `module` reaches; null for any other node. */
const placeOf = (node: Node, module: Module, link: Link | null, seen: Set<string>): Place | null => {
    const [first, ...members] = chain(node) ?? [];
    if (first === undefined) return null;
    const binding = module.bindings.get(first);
    if (binding === undefined) return { kind: "error", error: `${first} isn't bound at module scope` };
    if (members.length > 0 && module.changed.has(first)) return unreadable;
    const start: Place = binding.kind !== "import" && binding.kind !== "importNamespace" ? { kind: "binding", module, name: first, binding }
        : link === null ? { kind: "unlinked" } : resolveBinding(link, module, first, binding);
    return members.reduce<Place>((place, member) => memberOf(place, member, link, seen), start);
};

/** What a place names: the list or key its definition is, or a list written in an object's field. */
const followPlace = (place: Place, kernel: Module, link: Link | null, reference: string, wanted: Wanted, seen: Set<string>): Followed => {
    const what = wanted === "list" ? "a list" : "a key or a list";
    switch (place.kind) {
        case "field": {
            const { node, module } = place;
            const literal = node.type === "ArrayExpression" ? node : indexedList(node, module);
            if (literal !== null) return { literal, module, reference };
            const identity = `${module.file}\0${node.start}`;
            if (seen.has(identity)) return { error: `${reference} refers to itself` };
            seen.add(identity);
            const named = placeOf(node, module, link, seen);
            return named === null ? { error: `${reference} isn't ${what} the compiler can read` } : followPlace(named, kernel, link, reference, wanted, seen);
        }
        // Without a linker nothing imported can be read, so a name that may be one key is taken as one.
        case "unlinked": return wanted === "list" ? { error: `${reference} is imported, and this build doesn't link imports` } : { key: null };
        case "absent": return { error: `${reference} names a field its object doesn't have` };
        case "unreadable": return { error: `${reference} isn't ${what} the compiler can read: it reads a module namespace's members and the fields of a const object literal the module doesn't change` };
        default: return followResolved(place, kernel, link, reference, wanted, seen);
    }
};

/** What a node of `scope` names: an array literal, or the definition an identifier or a member chain names. */
const find = (node: Node, scope: Module, kernel: Module, link: Link | null, wanted: Wanted): Followed => {
    if (node.type === "ArrayExpression") return { literal: node, module: scope, reference: "" };
    const seen = new Set<string>();
    const place = placeOf(node, scope, link, seen);
    if (place === null) return { error: "commands and kernel declarations name a list as an array literal, or a constant holding one" };
    return followPlace(place, kernel, link, chain(node)?.join(".") ?? "", wanted, seen);
};

/**
 * The definition of the key a node of `module` names, an identifier or a namespace member chain, as `file\0binding`;
 * null where it names no key the build can read. Throws a `Pending` while what it imports is loading.
 */
export const keyDefinitionOf = (node: Node, module: Module, link: Link | null): string | null => {
    const found = find(node, module, module, link, "either");
    return "key" in found ? found.key : null;
};

/** The identity of what a binding of `module` defines: its module and name, through imports; null where it can't be followed. */
const definition = (module: Module, name: string, binding: ModuleBinding, link: Link | null): string | null => {
    if (binding.kind !== "import" && binding.kind !== "importNamespace") return `${module.file}\0${name}`;
    if (link === null) return null;
    const resolved = resolveBinding(link, module, name, binding);
    return resolved.kind === "binding" ? `${resolved.module.file}\0${resolved.name}` : null;
};

/** A short, stable hash of a definition's identity, so each key a module imports has one local name across its kernels. */
const hashOf = (text: string): string => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    return (hash >>> 0).toString(36);
};

/**
 * Lists as `kernel` reads them. `nodes` are the kernel's declaration and body: the kernel's names for keys of other
 * modules' lists are found among the module-scope identifiers they use, so only those are followed.
 */
export const createLists = (kernel: Module, link: Link | null, nodes: readonly Node[]): Lists => {
    /** Each key definition's name in the kernel's module, filled from the kernel's identifiers when a list of another module is first read. */
    let named: Map<string, string> | null = null;
    /** The keys the kernel's module imports, by the local name it gives each. */
    const imported = new Map<string, KeyImport>();
    /** The definition of each name the kernel gives a key, where the kernel's module doesn't bind the name. */
    const unbound = new Map<string, string>();
    const kernelNames = (): Map<string, string> => {
        if (named === null) {
            const found = new Map<string, string>();
            const followed = new Set<string>();
            const visit = (node: Node): void => {
                if (node.type === "Identifier" && !followed.has(node.name)) {
                    followed.add(node.name);
                    const binding = kernel.bindings.get(node.name);
                    const defined = binding === undefined ? null : definition(kernel, node.name, binding, link);
                    if (defined !== null && !found.has(defined)) found.set(defined, node.name);
                }
                for (const child of children(node)) visit(child);
            };
            for (const node of nodes) visit(node);
            named = found;
        }
        return named;
    };
    /** The kernel's binding of a definition, else `fallback`, an expression of the kernel's module naming it, else an import of it. */
    const nameOf = (identity: string, fallback: string | null): string | { readonly error: string } => {
        const known = kernelNames();
        const name = known.get(identity);
        if (name !== undefined) return name;
        const made = fallback ?? importOf(identity);
        if (typeof made === "string") {
            known.set(identity, made);
            unbound.set(made, identity);
        }
        return made;
    };
    /** A local name for the kernel's module to import a definition by, from its module's exports. */
    const importOf = (identity: string): string | { readonly error: string } => {
        const [file = "", name = ""] = identity.split("\0");
        const module = link === null ? null : link.module(file);
        if (module === null || "error" in module) return { error: `${name} can't be read from ${file}` };
        const exported = [...module.exports].find(([, entry]) => entry.kind === "local" && entry.local === name)?.[0];
        if (exported === undefined) return { error: `${name} isn't exported from ${file}, so the kernel's module can't name it; export it, or import it into the kernel's module` };
        const local = `${/^[A-Za-z_$][\w$]*$/.test(exported) ? exported : "key"}$k${hashOf(identity)}`;
        imported.set(local, { local, file, imported: exported });
        return local;
    };
    const key = (name: string, module: Module): string | { readonly error: string } => {
        if (module === kernel) return name;
        const binding = module.bindings.get(name);
        const identity = binding === undefined ? null : definition(module, name, binding, link);
        return identity === null ? { error: `${name} isn't a key the build can follow from ${module.file}` } : nameOf(identity, null);
    };
    /**
     * Adds the keys a list of `scope` names to `result`; `within` holds the lists it's spread in. `through` is the
     * list the kernel's module names that holds them, and where its own start in `result`: its elements name keys
     * nothing else there does.
     */
    const collect = (node: Node, scope: Module, through: { readonly reference: string; readonly start: number } | null, within: readonly ArrayExpression[], result: string[]): { readonly error: string } | null => {
        const found = find(node, scope, kernel, link, "list");
        if ("key" in found) {
            const reference = chain(node)?.join(".") ?? "";
            return { error: `${reference} is a key, not a list of components; list it as [${reference}]` };
        }
        if (!("literal" in found)) return found;
        const { literal, module, reference } = found;
        if (within.includes(literal)) return { error: `${reference} refers to itself` };
        // A list reached from the kernel's module can name its own keys; one reached from a helper's can't.
        const holder = through ?? (scope === kernel ? { reference, start: result.length } : null);
        for (const element of literal.elements) {
            // A list may spread another its module can read: `[...Unit, tagged]`.
            if (element?.type === "SpreadElement") {
                const failed = collect(element.argument, module, module === kernel ? null : holder, [...within, literal], result);
                if (failed !== null) return failed;
                continue;
            }
            // A key named through a namespace, `Todo.done`, is the key it resolves to.
            if (element?.type === "MemberExpression" && chain(element) !== null) {
                const named = component(element, module);
                if (named.kind === "error") return { error: named.error };
                if (named.kind === "list") return { error: `${chain(element)?.join(".") ?? ""} is a list of components, not a key; spread it, [...${chain(element)?.join(".") ?? ""}]` };
                result.push(named.name);
                continue;
            }
            const binding = element?.type === "Identifier" ? module.bindings.get(element.name) : undefined;
            if (element?.type !== "Identifier" || binding === undefined) {
                return { error: module === scope ? "lists name keys by identifiers bound at module scope" : `${reference} names a key by something other than an identifier bound at the scope of ${module.file}` };
            }
            if (module === kernel) {
                result.push(element.name);
                continue;
            }
            const fallback = holder === null ? null : `${holder.reference}[${result.length - holder.start}]`;
            const identity = definition(module, element.name, binding, link);
            const name = identity === null ? fallback ?? { error: `${element.name} isn't a key the build can follow from ${module.file}` } : nameOf(identity, fallback);
            if (typeof name !== "string") return name;
            result.push(name);
        }
        return null;
    };
    const names = (node: Node, scope: Module = kernel): ListNames => {
        const result: string[] = [];
        return collect(node, scope, null, [], result) ?? result;
    };
    const component = (node: Node, scope: Module = kernel): Named => {
        const found = find(node, scope, kernel, link, "either");
        if ("literal" in found) return { kind: "list" };
        if ("error" in found) return { kind: "error", error: found.error };
        const reference = chain(node)?.join(".") ?? "";
        // A key named by an identifier is that identifier, or in a helper's module the kernel's name for its definition;
        // one named through a namespace is the kernel's own binding of its definition where it has one.
        if (scope !== kernel) {
            const name = found.key === null ? { error: `${reference} isn't a key the build can follow from ${scope.file}` } : nameOf(found.key, null);
            return typeof name === "string" ? { kind: "key", name } : { kind: "error", error: name.error };
        }
        if (node.type === "Identifier" || found.key === null) return { kind: "key", name: reference };
        const name = nameOf(found.key, reference);
        return { kind: "key", name: typeof name === "string" ? name : reference };
    };
    /** The definition the kernel names `name`: its binding's, or an import's. */
    const identityOf = (name: string): string | null => {
        const binding = kernel.bindings.get(name);
        return binding === undefined ? unbound.get(name) ?? null : definition(kernel, name, binding, link);
    };
    const reduction = (name: string): { readonly operator: string | undefined; readonly file: string } | null => {
        const identity = identityOf(name);
        if (identity === null) return null;
        const [file = "", defined = ""] = identity.split("\0");
        return { operator: link?.reductionOf?.(file, defined), file };
    };
    /** Whether a key the kernel names is a shared component, as its declaration's module says. */
    const shared = (name: string): boolean => {
        const identity = identityOf(name);
        if (identity === null) return false;
        const [file = "", defined = ""] = identity.split("\0");
        return link?.sharedOf?.(file, defined) === true;
    };
    const query = (node: Node, scope: Module = kernel): QueryNames => {
        const found = followQuery(node, scope, link);
        if ("error" in found) return found;
        if ("unlinked" in found) return { error: "its query is imported, and this build doesn't link imports" };
        const result: { with: string[]; not: string[]; where: string[] } = { with: [], not: [], where: [] };
        for (const part of found.parts) {
            if (part.kind === "where") {
                const named = component(part.node, part.module);
                if (named.kind === "error") return { error: named.error };
                if (named.kind === "list") return { error: "a query's where names each component by its key, not a list" };
                result.where.push(named.name);
                continue;
            }
            const listed = names(part.node, part.module);
            if ("error" in listed) return listed;
            result[part.kind].push(...listed);
        }
        return result;
    };
    const array = (name: string): ArrayKind | undefined => {
        const identity = identityOf(name);
        if (identity === null) return undefined;
        const [file = "", defined = ""] = identity.split("\0");
        return link?.arrayOf?.(file, defined);
    };
    const schema = (name: string): Schema | undefined => {
        const identity = identityOf(name);
        if (identity === null) return undefined;
        const [file = "", defined = ""] = identity.split("\0");
        return link?.schemaOf?.(file, defined);
    };
    const object = (name: string): boolean => {
        const [file, defined] = identityOf(name)?.split("\0") ?? [];
        return file !== undefined && defined !== undefined && link?.objectOf?.(file, defined) === true;
    };
    const bindingOf = (name: string): string | null => identityOf(name)?.split("\0")[1] ?? null;
    return { schema, object, bindingOf, names, component, key, query, imports: () => [...imported.values()], reduction, shared, array };
};

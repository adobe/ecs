// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Expression, FunctionDeclaration, MaybeNamedFunctionDeclaration, Node, ObjectExpression, Program, SimpleCallExpression } from 'estree';
import { compileKernel, type CompiledKernel } from './compile-kernel.js';
import { createLists, keyDefinitionOf, type KeyImport, type ListNames, type Named } from './lists.js';
import { followQuery } from './queries.js';
import { children, declaredIn, isFunction } from './estree.js';
import { fail, failureOf, type Failure } from './failure.js';
import { isPending, type Link, type Linker } from './link.js';
import { createModule, locateIn, type Module, type ModuleBinding } from './module-scope.js';
import type { Schema } from '../../interface/schema/schema.js';
import type { PackageCopies, PackageCopy } from './package-copies.js';
import { archetypeFunction } from './archetypes.js';
import { despawnSites, listSites, spawnSites } from './spawns.js';
import { kernelOf, type KernelRequest } from './signature.js';
import { noUses, usedBy, type Assignment, type Used } from './body-access.js';
import { codeOf } from './literals.js';
import { inlinedOf, unassignable, type Inlined } from './single-values.js';
import { arrayUsesOf, escapeRewrites, mapFunction } from './number-arrays.js';
import { rewritten, withWholeNodes, wrapping, type Rewrite } from './rewrites.js';
import type { ArrayKind } from './augmentations.js';
import { checkPredicate, predicatesOf } from './predicates.js';
import { accessText, followsAll, inOrder, resolvedDeclaration, unrequired, type QueryKeys } from './inferred.js';
import { neverReachesCommands } from './terminal.js';
import { basename, dirname, relative } from './posix.js';
import { lookupSites } from './lookups.js';
import { terminalBodiesName } from '../world/terminal.js';
import { accessName as accessName$ } from '../../interface/registry/ids.js';

export type Parse = (code: string) => Program;
/**
 * The copy of the package an import specifier, resolved from the module being transformed, is a module of that exports
 * `namespace`; null when it's no such module. Compiled code imports the runtime from that copy.
 */
export type ResolveSystemImport = (source: string, namespace: "System") => Promise<PackageCopy | null>;
/**
 * The JS expression for kernel `index`'s module url. `identity` is everything the description and module are
 * compiled to (the description without its url, plus the module source), so it can version the url.
 */
export type KernelUrl = (index: number, identity: string) => string;
/**
 * `kernels[i]` is the source of kernel `i`'s module, which exports `create`. `dependencies` are the other files
 * whose functions and constants the kernels inline, or that compiling them read before failing.
 */
export type TransformResult =
    | { readonly code: string; readonly kernels: readonly string[]; readonly dependencies: readonly string[]; readonly warnings: readonly string[] }
    | { readonly failure: Failure; readonly dependencies: readonly string[] };

/** The module's local names of the package's `System`, and the copy of the package the first of them comes from. */
const systemLocals = async (program: Program, resolveSystemImport: ResolveSystemImport): Promise<{ readonly locals: ReadonlyMap<string, "System">; readonly copy: PackageCopy | null }> => {
    const locals = new Map<string, "System">();
    let copy: PackageCopy | null = null;
    for (const statement of program.body) {
        if (statement.type !== "ImportDeclaration" || typeof statement.source.value !== "string") continue;
        const specifiers = statement.specifiers.flatMap(specifier => specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier"
            && specifier.imported.name === "System" ? [specifier.local.name] : []);
        for (const local of specifiers) {
            const resolved = await resolveSystemImport(statement.source.value, "System");
            if (resolved === null) continue;
            copy ??= resolved;
            locals.set(local, "System");
        }
    }
    return { locals, copy };
};

/** What made a body: `System.create`, `System.render`, `System.exited`, `System.entered` (sync systems internally) or `System.changes`. */
export type Created = "system" | "render" | "exited" | "entered" | "changes";

const createdByMethod: { readonly [method: string]: Created } = { create: "system", render: "render", exited: "exited", entered: "entered", changes: "changes" };

/** `System.create`, `System.render`, `System.exited`, `System.entered` or `System.changes`, whose bodies the build reads; null for any other call. */
export const createdBy = (node: SimpleCallExpression, locals: ReadonlyMap<string, "System">): Created | null => {
    if (node.callee.type !== "MemberExpression" || node.callee.computed || node.callee.object.type !== "Identifier" || node.callee.property.type !== "Identifier") return null;
    if (locals.get(node.callee.object.name) !== "System") return null;
    return Object.hasOwn(createdByMethod, node.callee.property.name) ? createdByMethod[node.callee.property.name] : null;
};

/**
 * Which parameters are the row and the context: a system without `components` takes only its context, an exited or entered
 * system its row first, a render system its GPU context first, and a changes system its changes first.
 */
export const positionsOf = (created: Created, declaration: ObjectExpression): { readonly row: number; readonly context: number } => {
    if (created === "changes" || created === "render") return { row: -1, context: 1 };
    if (created === "exited" || created === "entered") return { row: 0, context: 1 };
    const rowed = declaration.properties.some(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "components");
    return rowed ? { row: 0, context: 1 } : { row: -1, context: 0 };
};

/**
 * A site's function, `name`, taking `parameters` and running `statements`, in which `p` is `value`, prepared once and
 * read in module scope, so no binding the function declares can capture a key in it (`hygiene.test.ts`). It's a `const`
 * before the module's first statement, so there before any of them runs a system. A `hoisted` one is a function
 * preparing `value` at its first call, for a system a function declaration makes, which a module importing this one in
 * a cycle may call before this one's first statement; that costs a check a call, so no other site is.
 */
const siteFunction = (name: string, value: string, parameters: readonly string[], statements: string, hoisted: boolean): string => hoisted
    ? `var ${name}$site; function ${name}$made() { return ${value}; } function ${name}(${parameters.join(", ")}) { const p = ${name}$site ??= ${name}$made(); ${statements} }`
    : `const ${name} = (p => (${parameters.join(", ")}) => { ${statements} })(${value});`;

/** A name for each value a site passes. */
const valueNames = (count: number): readonly string[] => Array.from({ length: count }, (_, k) => `v${k}`);

/**
 * A spawn site's function: the components, then one parameter per value, so values pass without an object to a
 * spawner generated for the site's key order and the list's shape (`PreparedSpawn` in `world/prepared-spawn.ts`).
 */
const spawnFunction = (name: string, prepare: string, keys: readonly string[], hoisted: boolean): string => {
    const values = valueNames(keys.length);
    return siteFunction(name, `${prepare}(() => [${keys.join(", ")}])`, ["c", "l", ...values],
        `const s = p.begin(c, l); return s === null ? p.fallback(c, l, [${values.join(", ")}]) : s(${values.join(", ")});`, hoisted);
};

/**
 * An add site's function: the entity, the components, then one parameter per value, each appended straight to the
 * commands' buffer (`PreparedAdd` in `world/prepared-spawn.ts`).
 */
const addFunction = (name: string, prepare: string, keys: readonly string[], hoisted: boolean): string => {
    const values = valueNames(keys.length);
    return siteFunction(name, `${prepare}(() => [${keys.join(", ")}])`, ["c", "e", "l", ...values],
        `if (p.begin(c, e, l)) { ${values.map((value, k) => `p.value(${k}, ${value}); `).join("")}p.end(); } else p.fallback(c, e, l, [${values.join(", ")}]);`, hoisted);
};

/** A lookup site's function: the lookup, then one parameter per value of its key (`world/prepared-lookup.ts`). */
const lookupFunction = (name: string, prepare: string, shape: string, count: number, hoisted: boolean): string => {
    const value = `${prepare}(${shape}).find`;
    const parameters = ["l", ...valueNames(count)];
    return hoisted ? siteFunction(name, value, parameters, `return p(${parameters.join(", ")});`, hoisted) : `const ${name} = ${value};`;
};

/**
 * A declaration written in place: an object literal, or one passed to a call that wraps it, as a helper giving it a
 * label or an id does; undefined for anything else.
 */
export const literalOf = (node: Node | undefined): ObjectExpression | undefined => {
    if (node?.type === "ObjectExpression") return node;
    if (node?.type === "CallExpression" && node.arguments[0]?.type === "ObjectExpression") return node.arguments[0];
    return undefined;
};

/** Fails the build for a key the body uses that its declaration doesn't require, which would otherwise narrow what it matches unseen. */
const requireRequired = (used: Used, declaration: ObjectExpression, body: Node, queries: QueryKeys): void => {
    const found = unrequired(used, declaration, queries);
    if (found !== null) fail(body, `${found.key} isn't in ${found.list}, so the system doesn't require it: add it there to use it`);
};

/** A function declaration with a name, which `export default` may leave out. */
const isNamed = (node: FunctionDeclaration | MaybeNamedFunctionDeclaration): node is FunctionDeclaration => node.id !== null;

/** The function a module-scope binding holds: a function declaration, or a `const` initialized by one. */
export const functionOf = (binding: ModuleBinding | undefined): Node | undefined => {
    if (binding?.kind === "function") return isNamed(binding.node) ? binding.node : undefined;
    if (binding?.kind === "const" && isFunction(binding.init)) return binding.init;
    return undefined;
};

/** The declaration of a system that declares nothing, made from its body alone. */
const empty: ObjectExpression = { type: "ObjectExpression", properties: [], start: 0, end: 0 };

/** Whether a declaration has property `name`, written out. */
/** Whether a declaration gives `name` the literal `true`, as the world takes `readonly`. */
const declaresTrue = (declaration: ObjectExpression, name: string): boolean => declaration.properties.some(property =>
    property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === name
    && property.value.type === "Literal" && property.value.value === true);

/** How the module at `importer` imports the file `file`: by its path relative to the importer's. */
const specifierOf = (importer: string, file: string): string => {
    const path = relative(dirname(importer), file);
    return path.startsWith("../") ? path : `./${path}`;
};

const uniqueName = (code: string, base: string): string => {
    let name = base;
    for (let n = 1; code.includes(name); n++) name = `${base}${n}`;
    return name;
};

/** Compiles a kernel, loading what it imports as compiling reaches it. */
const compileLinked = async (declaration: ObjectExpression, body: Node, module: Module, request: KernelRequest, link: Link | null, packages: PackageCopies | null, constants: ReadonlyMap<string, Inlined>): Promise<CompiledKernel> => {
    for (;;) {
        try {
            return compileKernel(declaration, body, module, request.target, link, !request.required, packages, constants);
        } catch (error) {
            if (!isPending(error)) throw error;
            await error.pending;
        }
    }
};

/**
 * What describing a module's systems reads of its transform (`describe.ts`), made only when asked: the module as
 * transformed, its names of `System`, each kernel it compiled and each body it tried that left the
 * subset, by the call, and a compile of any system's body as a kernel required for `target`.
 */
export type TransformedSites = {
    readonly program: Program;
    readonly module: Module;
    readonly locals: ReadonlyMap<string, "System">;
    readonly link: Link | null;
    readonly kernels: ReadonlyMap<Node, { readonly kernel: CompiledKernel; readonly required: boolean }>;
    readonly tried: ReadonlyMap<Node, Failure>;
    readonly compile: (declaration: ObjectExpression, body: Node, target: "cpu" | "gpu") => Promise<CompiledKernel | Failure>;
};

type KernelSite = { readonly node: SimpleCallExpression; readonly declaration: ObjectExpression; readonly body: Node; readonly request: KernelRequest; readonly used: Used };

/**
 * The module's `System.create` calls that compile to kernels, required or, when `automatic`, tried: at module scope,
 * with an inline body. Throws for a required one elsewhere or without one; a tried one there runs as written.
 */
const kernelSites = (program: Program, locals: ReadonlyMap<string, "System">, automatic: boolean, module: Module, queries: QueryKeys, arrayKind: (key: string) => ArrayKind | undefined): readonly KernelSite[] => {
    const isArray = (key: string): boolean => arrayKind(key) !== undefined;
    const sites: KernelSite[] = [];
    const visit = (node: Node, nested: boolean): void => {
        if (node.type === "CallExpression" && createdBy(node, locals) === "system") {
            const [declaration, body] = node.arguments;
            // One argument makes a composite, or a system from its body alone: never a kernel.
            const request = declaration?.type === "ObjectExpression" && body !== undefined ? kernelOf(declaration) : null;
            if (declaration?.type === "ObjectExpression" && request !== null) {
                const inline = body !== undefined && isFunction(body);
                if (request.required && nested) fail(node, "kernel systems must be declared at module scope");
                if (request.required && !inline) fail(node, "a kernel needs an inline body");
                if (!nested && inline && (request.required || automatic)) {
                    const positions = positionsOf("system", declaration);
                    // What it writes of arrays of numbers' elements, through consts and functions too, it writes.
                    const elements = readsArrays(body, isArray) ? arrayUsesOf(body, positions, module.bindings, arrayKind, unwritten) : null;
                    const used = withElementWrites(inOrder(usedBy(declaration, body, module.bindings, positions), declaration, queries), elements);
                    requireRequired(used, declaration, body, queries);
                    // A kernel compiles from what its body uses, so the build must see every use.
                    if (followsAll(used, declaration)) sites.push({ node, declaration, body, request, used });
                    else if (request.required) fail(body, "a kernel's body indexes its row and context by key directly, or destructures them by key, so the build sees what it reads and writes; it can't pass them on, alias or spread them");
                }
            }
        }
        const inner = nested || isFunction(node);
        for (const child of children(node)) visit(child, inner);
    };
    visit(program, false);
    return sites;
};

/**
 * Wraps each kernel `System.create(declaration, body)` call as `attachKernel(call, description)`, and returns each
 * kernel's `create` as its own module, referenced by `description.url`. Functions and constants kernels import are
 * inlined through `linker`.
 * Also passes the values of main-thread spawns and adds of literal keys positionally (`spawns.ts`).
 * Returns null when the module has neither, and a `Failure` when a kernel leaves the subset.
 */
export const transformKernels = async (
    code: string, id: string, parse: Parse, resolveSystemImport: ResolveSystemImport, kernelUrl: KernelUrl, linker?: Linker,
    /** Whether unflagged systems are tried as kernels; tests turn it off to run their bodies as written. */
    automatic = true,
    /** How messages name the module: its path in its package; the file's name without one. */
    label?: string,
    /** The copies of the package modules are in, the linker's by default: which modules are its interface. */
    packages: PackageCopies | null = linker?.packages ?? null,
    /** Reads what describing the module's systems needs, after its kernels compiled; the plugin never passes it. */
    describe?: (sites: TransformedSites) => Promise<void>,
    /** Which of the calls declaring `kernel: "wasm"` have no WASM, and why (`describe.ts`); called only with such calls. */
    withoutWasm?: (sites: TransformedSites, nodes: readonly SimpleCallExpression[]) => Promise<ReadonlyMap<SimpleCallExpression, string>>,
): Promise<TransformResult | null> => {
    if (!code.includes("System") || id.includes("\0")) return null;
    const program = parse(code);
    const { locals, copy } = await systemLocals(program, resolveSystemImport);
    if (copy === null) return null;
    const file = id.split("?")[0] ?? id;
    const module = createModule(file, program, locateIn(code));
    linker?.add(module);
    const dependencies = new Set<string>();
    const at = (node: Node): string => {
        const { line, column } = module.locate(node.start);
        return `${label ?? basename(file)}:${line}:${column}`;
    };
    const warnings: string[] = [];
    const accessName = uniqueName(code, "access$");
    let accessing = false;
    /** Depends on a module whose types were read, and on the files they were read from. */
    const dependOnTypes = (declaring: string): void => {
        for (const read of [declaring, ...linker?.schemaFilesOf?.(declaring) ?? []]) if (read !== file) dependencies.add(read);
    };
    const link: Link | null = linker === undefined ? null : {
        module: dependency => {
            if (dependency !== file) dependencies.add(dependency);
            return linker.module(dependency);
        },
        resolve: linker.resolve,
        reductionOf: linker.reductionOf,
        sharedOf: linker.sharedOf,
        arrayOf: linker.arrayOf,
        loadSchemas: async dependency => {
            const files = await linker.loadSchemas?.(dependency) ?? [];
            dependOnTypes(dependency);
            return files;
        },
        ...linker.schemaOf === undefined ? {} : {
            schemaOf: (dependency: string, binding: string) => {
                const schema = linker.schemaOf?.(dependency, binding);
                dependOnTypes(dependency);
                return schema;
            },
            objectOf: linker.objectOf,
        },
        packages: linker.packages,
    };
    const attach = uniqueName(code, "attachKernel$");
    const prepare = uniqueName(code, "prepareSpawn$");
    const prepareAddName = uniqueName(code, "prepareAdd$");
    const spawnName = uniqueName(code, "spawn$");
    const terminal = uniqueName(code, "terminal$");
    const prepareLookupName = uniqueName(code, "prepareLookup$");
    const lookupName = uniqueName(code, "lookup$");
    const listName = uniqueName(code, "list$");
    const archetypeName = uniqueName(code, "archetype$");
    const copyName = uniqueName(code, "copyArray$");
    const mapName = uniqueName(code, "mapArray$");
    const intoName = uniqueName(code, "intoArray$");
    const copyIntoName = uniqueName(code, "copyInto$");
    const specifiers = packageSpecifiersOf(program, locals);
    /** How many numbers the values of a vector namespace the module imports from the package hold, by its local name. */
    const vector = (name: string): number | undefined => {
        const binding = module.bindings.get(name);
        return binding?.kind === "import" && specifiers.has(binding.specifier) ? vectorSizes.get(binding.imported) : undefined;
    };
    /** What compiled code names the global `Array` by: another name where the module declares one of its own anywhere. */
    let array = module.bindings.has("Array") ? "globalThis.Array" : "Array";
    declaredIn(program, name => { if (name === "Array") array = "globalThis.Array"; });
    /** The functions of the sites of structs' members in arrays, and how many there are. */
    const arraySites: string[] = [];
    let sites = 0;
    let mapping = false;
    /** Whether a body's arrays of numbers have rewrites keeping them inside its runs (`number-arrays.ts`). */
    let copies = false;
    /** The bodies whose arrays are rewritten, by where each starts and its positions: one given by name may be several systems'. */
    const arrayBodies = new Set<string>();
    /** The keys, as written, that name arrays of numbers. */
    let arrayKeys: ReadonlyMap<string, ArrayKind> = new Map();
    const isArray = (key: string): boolean => arrayKeys.has(key);
    const arrayKind = (key: string): ArrayKind | undefined => arrayKeys.get(key);
    let indexing = false;
    let looking = false;
    let terminals = false;
    const rewrites: Rewrite[] = [];
    const kernels: string[] = [];
    /** Each compiled kernel's description, by its call, and whether its declaration required it. */
    const compiled = new Map<Node, { readonly description: string; readonly required: boolean; readonly used: Used }>();
    /** What bodies prepare once, declared before the module's first statement, so there for a top-level `await` running them. */
    const early: string[] = [];
    /** What's usable before its statement runs, appended to the module: functions, and variables bodies give their values. */
    const late: string[] = [];
    let prepared = 0;
    let adding = false;
    let spawning = false;
    /** The names `outermost`, the outermost function around a node, declares anywhere: any may shadow a module's key there. */
    const shadowedBy = (outermost: Node | null): ReadonlySet<string> => {
        const names = new Set<string>();
        if (outermost !== null) declaredIn(outermost, name => names.add(name));
        return names;
    };
    /** What each query a declaration names requires, by its node (`readQueries`). */
    let queries: ReadonlyMap<Node, readonly string[] | null> = new Map();
    const queryKeys: QueryKeys = node => queries.get(node) ?? null;
    /** By each `System.create` call whose `filter` has predicates: the resources they read, null where the build can't follow them. */
    const whereReads = new Map<Node, ReadonlySet<string> | null>();
    /**
     * What a body uses with the arrays of numbers it's given: elements it writes, as changes inside their values, and
     * the rewrites keeping them inside its run. A system reading only, and every sync system, writes none.
     */
    const arraysIn = (used: Used, created: Created, declared: ObjectExpression, body: Node, positions: { readonly row: number; readonly context: number }, around: ReadonlySet<string>): Used => {
        if (arrayKeys.size === 0) return used;
        const uses = arrayUsesOf(body, positions, module.bindings, arrayKind, { map: mapName, copy: copyName, site: base => `${base}${sites++}`, into: intoName, copyInto: copyIntoName, vector, around, array });
        const reading = created !== "system" || declaresTrue(declared, "readonly");
        const written = [...uses.row, ...uses.resources];
        if (reading && written.length > 0) fail(body, `this system only reads, so it doesn't write the elements of ${written[0]}`);
        const writes = (group: "row" | "resources", key: string): boolean => {
            if (reading) return false;
            const lists = group === "row" ? used.query : used.resources;
            return lists === null || lists.write.has(key) || uses[group].has(key);
        };
        const escaping = escapeRewrites(uses, writes, copyName);
        const given = `${body.start} ${positions.row} ${positions.context}`;
        if (!arrayBodies.has(given)) {
            arrayBodies.add(given);
            rewrites.push(...escaping);
            arraySites.push(...uses.sites);
            mapping = mapping || uses.maps;
            copies = copies || escaping.length > 0;
        }
        return withElementWrites(used, uses);
    };
    const visit = (node: Node, nested: boolean, outermost: Node | null = null): void => {
        const created = node.type === "CallExpression" ? createdBy(node, locals) : null;
        const [first, second] = node.type === "CallExpression" ? node.arguments : [];
        /** Whether `node` is a function, written in place or bound by name at module scope. */
        const functional = (node: Node | undefined): boolean => node !== undefined && (isFunction(node) || (node.type === "Identifier" && functionOf(module.bindings.get(node.name)) !== undefined));
        // One argument that isn't a body makes a composite, of a list or a declaration: never a kernel, nor checked.
        const composite = created === "system" && first !== undefined && second === undefined && !functional(first);
        if (node.type === "CallExpression" && created !== null && !composite) {
            // A system that declares nothing is made from its body alone, which takes only its context.
            const alone = created === "system" && first !== undefined && functional(first) && second === undefined;
            const declaration = alone ? undefined : literalOf(first);
            const given = alone ? first : second;
            // A body given by name is the function its module binds it to, which the build reads in its place.
            const body = given?.type === "Identifier" ? functionOf(module.bindings.get(given.name)) ?? given : given;
            const kernel = compiled.get(node);
            const positions = alone ? { row: -1, context: 0 } : declaration?.type === "ObjectExpression" ? positionsOf(created, declaration) : created === "render" ? positionsOf(created, empty) : null;
            // A declaration not written in place, or a body that isn't a function written in place, is one the build can't
            // read: it takes what it uses from an internal factory, or fails where it's made.
            if (positions === null || first === undefined || first.type === "SpreadElement" || body === undefined || body.type === "SpreadElement" || !isFunction(body)) {
                for (const child of children(node)) visit(child, nested || isFunction(node), outermost ?? (isFunction(node) ? node : null));
                return;
            }
            // A row is bound to each entity in turn, so a body resuming later would read and write another's.
            if ((body.type === "ArrowFunctionExpression" || body.type === "FunctionExpression" || body.type === "FunctionDeclaration") && (body.async || body.generator)) {
                fail(body, `a body can't be ${body.async ? "async" : "a generator"}: its row and context are rebound for the next entity while it waits, so start the work and finish it in a later run`);
            }
            const declared = declaration?.type === "ObjectExpression" ? declaration : empty;
            const used = kernel?.used ?? inOrder(usedBy(declared, body, module.bindings, positions), declared, queryKeys);
            requireRequired(used, declared, body, queryKeys);
            const where = at(body);
            // A readonly system's row, a sync system's, and a lookup's rows it can't follow are taken as read whole, which is
            // what their declarations already say; a system's row taken as written whole would change its schedule unseen.
            if (created === "system" && used.rowLost !== undefined && !declaresTrue(declared, "readonly")) {
                fail(used.rowLost.at, `the build can't follow how this body uses its row, since ${used.rowLost.why}, so it would take every component in with, added and changed as written: index the row by key directly, or destructure it by key; or declare \`components: { whole: true }\` for a body that uses its row whole`);
            }
            if (used.lookupChanged !== undefined) {
                fail(used.lookupChanged.at, `this changes something inside ${used.lookupChanged.key}, which a lookup writes only whole: assign it a new value instead`);
            }
            // A kernel's body is kept for where it runs as written, so it's rewritten as any other.
            const literals = given === body ? inlined.get(node) : undefined;
            for (const { at, text } of literals?.reads ?? []) rewrites.push({ start: at.start, end: at.end, text: () => text });
            const withArrays = arraysIn(literals === undefined ? used : withoutReads(used, name => literals.names.has(name)), created, declared, body, positions, given === body ? shadowedBy(outermost) : new Set());
            accessing = true;
            const access = accessText(withArrays, where, whereReads.has(node) ? whereReads.get(node) ?? null : undefined);
            if (kernel !== undefined) {
                rewrites.push(wrapping(first, `${accessName}(`, `, ${access})`), wrapping(node, `${attach}(`, `, ${kernel.description}${kernel.required ? "" : ", true"})`));
                return;
            }
            // Rewrites within a body apply only to one written in place; a body given by name is only read.
            if (given !== body) {
                rewrites.push(wrapping(first, `${accessName}(`, `, ${access})`));
                return;
            }
            // A system whose body never reaches its commands is terminal where its declaration allows (`world/tails.ts`).
            if (created === "system" && neverReachesCommands(body, positions.context)) {
                terminals = true;
                rewrites.push(wrapping(body, `${terminal}(`, ")"));
            }
            // A body alone is the system's first argument, which takes what it uses, outside its terminal mark.
            rewrites.push(wrapping(first, `${accessName}(`, `, ${access})`));
            // Names declared around the body may shadow a module's keys, so only the module's own are hoisted.
            const shadowed = shadowedBy(outermost);
            // Only a function declaration's system may be made before the module's first statement runs.
            const hoisted = outermost?.type === "FunctionDeclaration";
            const declare = (text: string): void => void (hoisted ? late : early).push(text);
            // Lists of keys its commands take are made once, with an index, rather than on every call.
            for (const site of listSites(body, module.bindings, positions.context, shadowed)) {
                const name = `${listName}${prepared++}`;
                late.push(`var ${name};`);
                indexing = true;
                rewrites.push({ start: site.start, end: site.end, text: () => `(${name} ??= ${archetypeName}([${site.names.join(", ")}]))` });
            }
            // Literal declarations its commands despawn by are made once too, so each is read once.
            for (const site of despawnSites(body, module.bindings, positions.context, shadowed)) {
                const name = `${listName}${prepared++}`;
                late.push(`var ${name};`);
                rewrites.push(wrapping(site, `(${name} ??= `, ")"));
            }
            // Index lookups pass their key positionally, through a list of their own (`world/prepared-lookup.ts`).
            for (const site of declaration?.type !== "ObjectExpression" ? [] : lookupSites(body, declaration, positions.context)) {
                const name = `${lookupName}${prepared++}`;
                declare(lookupFunction(name, prepareLookupName, JSON.stringify(site.shape), site.values.length, hoisted));
                looking = true;
                rewrites.push({ start: site.start, end: site.end, text: slice => `${name}(${[site.callee, ...site.values].map(value => slice(value.start, value.end)).join(", ")})` });
            }
            const spawns = spawnSites(body, module.bindings, positions.context, shadowed);
            for (const site of spawns?.sites ?? []) {
                const name = `${spawnName}${prepared++}`;
                declare(site.kind === "spawn" ? spawnFunction(name, prepare, site.keys, hoisted) : addFunction(name, prepareAddName, site.keys, hoisted));
                if (site.kind === "add") adding = true;
                else spawning = true;
                const values = [...site.entity === null ? [] : [site.entity], site.components, ...site.values];
                rewrites.push({ start: site.start, end: site.end, text: slice => `${name}(${[spawns?.commands, ...values.map(value => slice(value.start, value.end))].join(", ")})` });
            }
        }
        const inner = nested || isFunction(node);
        for (const child of children(node)) visit(child, inner, outermost ?? (isFunction(node) ? node : null));
    };
    /** For describing, and for kernels requiring WASM: each kernel compiled and each tried body's failure, by its call. */
    const compiledKernels = new Map<Node, { readonly kernel: CompiledKernel; readonly required: boolean }>();
    const tried = new Map<Node, Failure>();
    /** Each kernel compiled, in the module's order. */
    const linked: { readonly node: SimpleCallExpression; readonly kernel: CompiledKernel; readonly required: boolean; readonly used: Used }[] = [];
    /** The calls declaring `kernel: "wasm"`. */
    const requiringWasm: SimpleCallExpression[] = [];
    /** The resources of one value the module's bodies read, by their keys as written, and each body's reads the build writes it in. */
    let constants: ReadonlyMap<string, Inlined> = new Map();
    let inlined: ReadonlyMap<Node, InlinedReads> = new Map();
    /** A kernel's declaration, without the resources it reads as literals. */
    const kernelDeclaration = (declaration: ObjectExpression, used: Used): ObjectExpression => resolvedDeclaration(declaration, withoutReads(used, name => {
        const value = constants.get(name);
        return typeof value === "number" || typeof value === "boolean";
    }));
    /** The keys kernels name that the module doesn't bind, which it imports, by local name. */
    const keyImports = new Map<string, KeyImport>();
    try {
        await checkPredicates(program, module, locals, link, whereReads);
        queries = await readQueries(program, module, locals, link);
        arrayKeys = await readArrayKeys(program, module, locals, link);
        ({ constants, inlined } = await readConstants(program, module, locals, link));
        for (const { node, declaration, body, request, used } of kernelSites(program, locals, automatic, module, queryKeys, arrayKind)) {
            let kernel: CompiledKernel;
            try {
                kernel = await compileLinked(kernelDeclaration(declaration, used), body, module, request, link, packages, constants);
            } catch (error) {
                // A body tried unflagged that leaves the subset runs as written.
                const failure = failureOf(error);
                if (!request.required && failure !== undefined) {
                    if (describe !== undefined) tried.set(node, failure);
                    continue;
                }
                throw error;
            }
            linked.push({ node, kernel, required: request.required, used });
            if (describe !== undefined || request.wasm) compiledKernels.set(node, { kernel, required: request.required });
            if (request.wasm) requiringWasm.push(node);
        }
        const sites: TransformedSites = {
            program, module, locals, link, kernels: compiledKernels, tried,
            compile: async (declaration, body, target) => {
                try {
                    const positions = positionsOf("system", declaration);
                    const elements = readsArrays(body, isArray) ? arrayUsesOf(body, positions, module.bindings, arrayKind, unwritten) : null;
                    const used = withElementWrites(inOrder(usedBy(declaration, body, module.bindings, positions), declaration, queryKeys), elements);
                    if (!followsAll(used, declaration)) return fail(body, "a kernel's body indexes its row and context by key directly, or destructures them by key, so the build sees what it reads and writes; it can't pass them on, alias or spread them");
                    return await compileLinked(kernelDeclaration(declaration, used), body, module, { target, required: true, wasm: false }, link, packages, constants);
                } catch (error) {
                    const failure = failureOf(error);
                    if (failure === undefined) throw error;
                    return failure;
                }
            },
        };
        if (requiringWasm.length > 0) {
            if (withoutWasm === undefined) throw new Error("Compiling kernel: \"wasm\" needs withoutWasm.");
            const reasons = await withoutWasm(sites, requiringWasm);
            for (const [node, reason] of reasons) fail(node, `kernel: "wasm" requires WASM, and this system has none: ${reason}`);
        }
        // A build emits a kernel's chunk as its url is made, so only once every kernel compiled.
        for (const { node, kernel, required, used } of linked) {
            for (const item of kernel.imports) keyImports.set(item.local, item);
            const source = `export const create = ${kernel.create};\n`;
            compiled.set(node, { description: kernel.description(kernelUrl(kernels.length, `${kernel.description("")}\n${source}`)), required, used });
            kernels.push(source);
        }
        visit(program, false);
        if (describe !== undefined) {
            await describe(sites);
        }
    } catch (error) {
        const failure = failureOf(error);
        if (failure === undefined) throw error;
        return { failure, dependencies: [...dependencies] };
    }
    if (rewrites.length === 0) return null;
    const imports = [
        ...kernels.length > 0 ? [`import { attachKernel as ${attach} } from ${JSON.stringify(copy.attachKernel)};`] : [],
        ...spawning ? [`import { prepareSpawn as ${prepare} } from ${JSON.stringify(copy.preparedSpawn)};`] : [],
        ...adding ? [`import { prepareAdd as ${prepareAddName} } from ${JSON.stringify(copy.preparedSpawn)};`] : [],
        ...[...keyImports.values()].map(item => `import { ${item.imported} as ${item.local} } from ${JSON.stringify(specifierOf(file, item.file))};`),
        ...looking ? [`import { prepareLookup as ${prepareLookupName} } from ${JSON.stringify(copy.preparedLookup)};`] : [],
    ];
    // On a line of the module's, so none moves: after a hashbang and directives, which come first, and before the first
    // statement's comments, which may be about it, and the module's own imports, so what a body calls has run before any
    // module importing this one in a cycle.
    const directive = program.body.filter(statement => "directive" in statement && typeof statement.directive === "string").at(-1);
    const after = directive?.end ?? /^#!.*/.exec(code)?.[0].length ?? 0;
    const from = after + code.slice(after).search(/\S/);
    const added = [...imports, ...early].map(text => `${text} `).join("");
    // A directive without a semicolon ends at its line's end, which a comment may come before.
    const ending = added !== "" && directive !== undefined && !code.slice(directive.start, directive.end).endsWith(";") ? "; " : "";
    const made = rewritten(code, withWholeNodes(program, rewrites));
    const result = made.slice(0, from) + ending + added + made.slice(from);
    const marking = terminals ? [`function ${terminal}(body) { const set = Symbol.for(${JSON.stringify(terminalBodiesName)}); (globalThis[set] || (globalThis[set] = new WeakSet())).add(body); return body; }`] : [];
    // An internal factory may have given its declaration what its body uses first, which stands.
    const giving = accessing ? [`function ${accessName}(made, uses) { const key = Symbol.for(${JSON.stringify(accessName$)}); const map = globalThis[key] || (globalThis[key] = new WeakMap()); if (!map.has(made)) map.set(made, uses); return made; }`] : [];
    const indexed = indexing ? [archetypeFunction(archetypeName)] : [];
    const copying = [
        ...copies ? [`function ${copyName}(value) { return ArrayBuffer.isView(value) ? ${array}.from(value) : typeof value?.toArray === "function" ? value.toArray() : value; }`] : [],
        ...new Set(arraySites),
        ...mapping ? [mapFunction(mapName, array)] : [],
    ];
    return { code: [result, ...late, ...marking, ...giving, ...indexed, ...copying].join("\n"), kernels, dependencies: [...dependencies], warnings };
};

/** The keys, as written, a node indexes or destructures by: identifiers and namespace members in computed positions. */
const computedKeys = (node: Node, found: Map<string, Node>): void => {
    const key = node.type === "MemberExpression" && node.computed ? node.property : node.type === "Property" && node.computed ? node.key : null;
    if (key !== null) {
        const name = writtenName(key);
        if (name !== null && !found.has(name)) found.set(name, key);
    }
    for (const child of children(node)) computedKeys(child, found);
};

/** Names for rewrites that are read for what they find, never written into the module. */
const unwritten = { map: "", copy: "", site: (base: string): string => base, into: "", copyInto: "", vector: (): undefined => undefined, around: new Set<string>(), array: "" };

/** How many numbers each of the package's vector namespaces' values hold. */
const vectorSizes: ReadonlyMap<string, number> = new Map([["Vec2", 2], ["Vec3", 3], ["Vec4", 4]]);

/** What a body uses, with the arrays of numbers whose elements it may write as changed inside their values. */
const withElementWrites = (used: Used, uses: { readonly row: ReadonlySet<string>; readonly resources: ReadonlySet<string> } | null): Used => {
    if (uses === null || (uses.row.size === 0 && uses.resources.size === 0)) return used;
    const query = used.query === null ? null : { ...used.query, mutate: new Set([...used.query.mutate, ...uses.row]) };
    const resources = used.resources === null ? null : { ...used.resources, mutate: new Set([...used.resources.mutate, ...uses.resources]) };
    return { ...used, query, resources };
};

/** Whether a body indexes or destructures anything by a key naming an array of numbers. */
const readsArrays = (body: Node, isArray: (key: string) => boolean): boolean => {
    const found = new Map<string, Node>();
    computedKeys(body, found);
    return [...found.keys()].some(isArray);
};

/**
 * The keys, as written in the module's systems' bodies, that name arrays of numbers, as their declarations' modules
 * declare them. Loads what they import as reading reaches it.
 */
const readArrayKeys = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null): Promise<ReadonlyMap<string, ArrayKind>> => {
    const arrays = new Map<string, ArrayKind>();
    if (link === null || link.arrayOf === undefined) return arrays;
    const candidates = new Map<string, Node>();
    const collect = (node: Node): void => {
        if (node.type === "CallExpression" && createdBy(node, locals) !== null) for (const argument of node.arguments) computedKeys(argument, candidates);
        else for (const child of children(node)) collect(child);
    };
    collect(program);
    for (const [name, node] of candidates) {
        const first = name.split(".")[0] ?? "";
        if (!module.bindings.has(first)) continue;
        for (;;) {
            try {
                const definition = keyDefinitionOf(node, module, link);
                if (definition !== null) {
                    const [file = "", binding = ""] = definition.split("\0");
                    await link.loadSchemas?.(file);
                    const kind = link.arrayOf(file, binding);
                    if (kind !== undefined) arrays.set(name, kind);
                }
                break;
            } catch (error) {
                if (!isPending(error)) throw error;
                await error.pending;
            }
        }
    }
    return arrays;
};

/** A list of keys a declaration's `resources` gives as written or reduced into, which types leave to the build. */
type ListedAssignments = { readonly list: Node; readonly declaration: ObjectExpression; readonly verb: Assignment["verb"] };

const listedAssignments = (declaration: ObjectExpression): readonly ListedAssignments[] => {
    const property = (object: ObjectExpression, name: string): Node | undefined => object.properties.flatMap(item =>
        item.type === "Property" && !item.computed && item.key.type === "Identifier" && item.key.name === name ? [item.value] : [])[0];
    const resources = property(declaration, "resources");
    if (resources?.type !== "ObjectExpression") return [];
    return ([["write", "assigns"], ["reduce", "reduces into"]] as const).flatMap(([name, verb]) => {
        const list = property(resources, name);
        return list === undefined ? [] : [{ list, declaration, verb }];
    });
};

/** The reads of a body the build writes as literals, and the resources it reads nowhere else, which leave its access. */
type InlinedReads = { readonly reads: readonly { readonly at: Node; readonly text: string }[]; readonly names: ReadonlySet<string> };

/** What a body uses without the resources `inlined` says it reads as literals. */
const withoutReads = (used: Used, inlined: (name: string) => boolean): Used => used.resources === null ? used
    : { ...used, resources: { ...used.resources, read: new Set([...used.resources.read].filter(name => !inlined(name))) } };

/** The nodes that start an expression statement, before which a parenthesis or a minus would join the line above. */
const statementStarts = (body: Node): ReadonlySet<number> => {
    const starts = new Set<number>();
    const visit = (node: Node): void => {
        if (node.type === "ExpressionStatement") starts.add(node.start);
        for (const child of children(node)) visit(child);
    };
    visit(body);
    return starts;
};

/**
 * The resources whose declared type is one value that the module's bodies read, with that value, and by each system's
 * call the reads in its body to write it in. Fails the build where a system gives one a value, even its own, since
 * its readers hold it as a literal. Loads what declares the resources as reading reaches it.
 */
const readConstants = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null): Promise<{ readonly constants: ReadonlyMap<string, Inlined>; readonly inlined: ReadonlyMap<Node, InlinedReads> }> => {
    const constants = new Map<string, Inlined>();
    const inlined = new Map<Node, InlinedReads>();
    if (link?.schemaOf === undefined) return { constants, inlined };
    const { schemaOf } = link;
    const assignments: Assignment[] = [];
    const bodies: { readonly node: Node; readonly body: Node; readonly uses: ReturnType<typeof noUses> }[] = [];
    const listed: ListedAssignments[] = [];
    const collect = (node: Node): void => {
        const created = node.type === "CallExpression" ? createdBy(node, locals) : null;
        if (node.type === "CallExpression" && created !== null) {
            const [first, second] = node.arguments;
            const declaration = literalOf(first);
            const given = declaration === undefined && second === undefined ? first : second;
            const body = given?.type === "Identifier" ? functionOf(module.bindings.get(given.name)) : given;
            if (declaration !== undefined) listed.push(...listedAssignments(declaration));
            if (body !== undefined && isFunction(body)) {
                // A system made from its body alone takes only its context.
                const uses = noUses();
                usedBy(declaration ?? empty, body, module.bindings, positionsOf(created, declaration ?? empty), uses);
                assignments.push(...uses.assignments);
                bodies.push({ node, body, uses });
            }
        }
        for (const child of children(node)) collect(child);
    };
    collect(program);
    /** Runs a check again once what it waits for has loaded. */
    const loaded = async (check: () => void): Promise<void> => {
        for (;;) {
            try {
                return check();
            } catch (error) {
                if (!isPending(error)) throw error;
                await error.pending;
            }
        }
    };
    const checkType = (at: Node, name: string, schema: Schema | undefined, verb: Assignment["verb"]): void => {
        const why = schema === undefined ? null : unassignable(name, schema, verb);
        if (why !== null) fail(at, why);
    };
    for (const { list, declaration, verb } of listed) {
        await loaded(() => {
            const lists = createLists(module, link, [declaration]);
            const names = lists.names(list);
            if ("error" in names) return;
            // A key written in the list is where it fails; one of a list it names or spreads, that list.
            const written = list.type === "ArrayExpression" ? list.elements.filter(element => element !== null) : [];
            for (const name of names) {
                const key = written.find(element => writtenName(element) === name);
                checkType(key ?? list, key === undefined ? lists.bindingOf(name) ?? name : name, lists.schema(name), verb);
            }
        });
    }
    const schemaOfKey = (key: Node): Schema | undefined => {
        const [file, binding] = keyDefinitionOf(key, module, link)?.split("\0") ?? [];
        return file === undefined || binding === undefined ? undefined : schemaOf(file, binding);
    };
    for (const { key, verb } of assignments) await loaded(() => checkType(key, writtenName(key) ?? "the resource", schemaOfKey(key), verb));
    const known = new Set<string>();
    for (const { uses } of bodies) {
        for (const { key, name } of [...uses.reads, ...uses.otherReads]) {
            if (known.has(name)) continue;
            known.add(name);
            await loaded(() => {
                const schema = schemaOfKey(key);
                const value = schema === undefined ? undefined : inlinedOf(schema);
                if (value !== undefined) constants.set(name, value);
            });
        }
    }
    if (constants.size === 0) return { constants, inlined };
    for (const { node, body, uses } of bodies) {
        const starts = statementStarts(body);
        const others = new Set(uses.otherReads.map(({ name }) => name));
        const reads = uses.reads.flatMap(({ at, name }) => {
            const value = constants.get(name);
            if (value === undefined) return [];
            if (!starts.has(at.start)) return [{ at, text: `(${codeOf(value)})` }];
            others.add(name);
            return [];
        });
        if (reads.length > 0) inlined.set(node, { reads, names: new Set(uses.reads.flatMap(({ name }) => constants.has(name) && !others.has(name) ? [name] : [])) });
    }
    return { constants, inlined };
};

/** The specifiers a module imports the package's `System` from: the package's own, whose values are fixed. */
const packageSpecifiersOf = (program: Program, locals: ReadonlyMap<string, "System">): ReadonlySet<string> => new Set(program.body.flatMap(statement =>
    statement.type === "ImportDeclaration" && typeof statement.source.value === "string" && statement.specifiers.some(specifier => locals.has(specifier.local.name)) ? [statement.source.value] : []));

/**
 * The declarations in a constructor's declaration that say which entities something matches, by `with`, `not` and
 * `where` and the queries they spread: an exited, entered or render system's own, its row's `components`, and each
 * lookup by entity's.
 */
const querySitesOf = (created: Created, declaration: ObjectExpression): readonly Expression[] => {
    const named = (node: ObjectExpression | Expression | undefined, name: string): Expression | undefined => {
        if (node?.type !== "ObjectExpression") return undefined;
        for (const property of node.properties) {
            if (property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === name && isExpression(property.value)) return property.value;
        }
        return undefined;
    };
    const found: Expression[] = [];
    if (created === "exited" || created === "entered" || created === "render") found.push(declaration);
    const row = named(declaration, "components");
    if (row !== undefined) found.push(row);
    const lookups = named(declaration, "lookup");
    if (lookups?.type === "ObjectExpression") {
        for (const property of lookups.properties) {
            if (property.type !== "Property" || property.computed || property.key.type !== "Identifier" || !isExpression(property.value)) continue;
            if (named(property.value, "index") === undefined) found.push(property.value);
        }
    }
    return found;
};

const isExpression = (node: Node): node is Expression => node.type !== "ObjectPattern" && node.type !== "ArrayPattern" && node.type !== "RestElement" && node.type !== "AssignmentPattern";

/** The names of an array literal's keys as written, bindings or namespaces' members; null where one is neither. */
const writtenNames = (node: Node): readonly string[] | null => {
    if (node.type !== "ArrayExpression") return null;
    const names: string[] = [];
    for (const element of node.elements) {
        const name = element === null ? null : writtenName(element);
        if (name === null) return null;
        names.push(name);
    }
    return names;
};

/** A key as written: an identifier, or a member chain of them, `Model.Todo.done`. */
const writtenName = (node: Node): string | null => {
    if (node.type === "Identifier") return node.name;
    if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
    const object = writtenName(node.object);
    return object === null ? null : `${object}.${node.property.name}`;
};

/**
 * Reads what each declaration a constructor is called with in place matches, its row's, its lookups' and an exited,
 * entered or render system's own, through the queries it spreads and the constants and imports holding them
 * (`queries.ts`). Records what each requires as the body names those keys, or null where it can't name them, by the
 * declaration's node.
 * Loads what they import as reading reaches it.
 */
const readQueries = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null): Promise<ReadonlyMap<Node, readonly string[] | null>> => {
    const required = new Map<Node, readonly string[] | null>();
    const sites: { readonly created: Created; readonly declaration: ObjectExpression; readonly body: Node | undefined }[] = [];
    const collect = (node: Node): void => {
        const created = node.type === "CallExpression" ? createdBy(node, locals) : null;
        if (node.type === "CallExpression" && created !== null) {
            const declaration = literalOf(node.arguments[0]);
            const body = node.arguments[1];
            if (declaration !== undefined) sites.push({ created, declaration, body: body?.type === "SpreadElement" ? undefined : body });
        }
        for (const child of children(node)) collect(child);
    };
    collect(program);
    for (const { created, declaration, body } of sites) {
        for (const node of querySitesOf(created, declaration)) {
            for (;;) {
                try {
                    const followed = followQuery(node, module, link);
                    if ("error" in followed || !("parts" in followed)) {
                        required.set(node, null);
                        break;
                    }
                    const lists = createLists(module, link, body === undefined ? [declaration] : [declaration, body]);
                    let names: string[] | null = [];
                    for (const part of followed.parts) {
                        if (part.kind === "not") continue;
                        const named = part.kind === "where"
                            ? part.module === module ? writtenName(part.node) : keyName(lists.component(part.node, part.module))
                            : (part.module === module ? writtenNames(part.node) : null) ?? listNames(lists.names(part.node, part.module));
                        if (named === null) {
                            names = null;
                            break;
                        }
                        if (typeof named === "string") names.push(named);
                        else names.push(...named);
                    }
                    required.set(node, names);
                    break;
                } catch (error) {
                    if (!isPending(error)) throw error;
                    await error.pending;
                }
            }
        }
    }
    return required;
};

const keyName = (named: Named): string | null => named.kind === "key" ? named.name : null;
const listNames = (names: ListNames): readonly string[] | null => "error" in names ? null : names;

/**
 * Checks each `System.create` call's `filter` predicates read only their value, resources, literals and module-scope
 * constants and pure functions, failing the build otherwise, and records the resources they read by the call, as the
 * build infers a body's. Loads what they import as checking reaches it.
 */
const checkPredicates = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null, reads: Map<Node, ReadonlySet<string> | null>): Promise<void> => {
    const specifiers = packageSpecifiersOf(program, locals);
    const sites: { readonly call: Node; readonly predicates: readonly Node[]; readonly outer: ReadonlySet<string> }[] = [];
    const collect = (node: Node, outermost: Node | null): void => {
        if (node.type === "CallExpression" && createdBy(node, locals) === "system") {
            const declaration = literalOf(node.arguments[0]);
            const predicates = declaration === undefined || node.arguments.length < 2 ? [] : predicatesOf(declaration, module);
            if (predicates.length > 0) {
                const outer = new Set<string>();
                if (outermost !== null) declaredIn(outermost, name => outer.add(name));
                sites.push({ call: node, predicates, outer });
            }
        }
        for (const child of children(node)) collect(child, outermost ?? (isFunction(node) ? node : null));
    };
    collect(program, null);
    for (const { call, predicates, outer } of sites) {
        let read: Set<string> | null = new Set<string>();
        for (const predicate of predicates) {
            for (;;) {
                try {
                    checkPredicate(predicate, module, link, outer, specifier => specifiers.has(specifier));
                    break;
                } catch (error) {
                    if (!isPending(error)) throw error;
                    await error.pending;
                }
            }
            const used = usedBy(empty, predicate, module.bindings, { row: -1, context: 1 }).resources;
            if (used !== null && (used.write.size > 0 || used.reduce.size > 0 || used.mutate.size > 0)) fail(predicate, "a filter predicate only reads resources");
            if (used === null || read === null) read = null;
            else for (const key of used.read) read.add(key);
        }
        reads.set(call, read);
    }
};

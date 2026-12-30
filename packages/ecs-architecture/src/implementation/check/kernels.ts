// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isTest, isTestFeature, type Graph } from '../graph.js';
import { declaratorIn } from '../map/systems.js';
import { chainOf, isLocal, lineOf, walk, type Module, type Node } from '../syntax.js';
import type { Context } from './context.js';
import { isSystem, referenceOrigin } from './systems.js';

/**
 * Which systems of a file the build gives no WASM, and why, by where each one's `System.create` call starts. One it
 * can't tell of, as only the world can lay out what it reads, isn't among them.
 */
export type WithoutWasmOf = (file: string) => Promise<ReadonlyMap<number, string>>;

/** What says how a system runs, or makes it one that is never a kernel. */
const declaring = new Set(['kernel', 'readonly', 'target', 'systems']);

/** An expression without the `as const` or `satisfies` around it. */
const unwrapped = (node: Node): Node => node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' ? unwrapped(node.expression) : node;

/**
 * The properties an object has: a literal's, those it spreads among them, or a module constant's holding one, imported
 * or not; undefined where that can't be read.
 */
const propertiesOf = (graph: Graph, file: string, given: Node, depth = 0): ReadonlySet<string> | undefined => {
    const node = unwrapped(given);
    if (depth > 8) return undefined;
    if (node.type !== 'ObjectExpression') {
        const module = graph.moduleOf(file), first = chainOf(node)?.[0];
        const origin = first === undefined || isLocal(module, node, first) ? undefined : referenceOrigin(graph, file, node);
        const held = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name)?.init;
        return origin === undefined || held === undefined || held === null ? undefined : propertiesOf(graph, origin.file, held, depth + 1);
    }
    const names = new Set<string>();
    for (const property of node.properties) {
        const found = property.type === 'SpreadElement' ? propertiesOf(graph, file, property.argument, depth + 1)
            : !property.computed && property.key.type === 'Identifier' ? [property.key.name] : undefined;
        if (found === undefined) return undefined;
        for (const name of found) names.add(name);
    }
    return names;
};

/** A call creating a system over rows whose declaration doesn't say how it runs, and whether that's all written in the call. */
type Undeclared = { readonly call: Node; readonly inPlace: boolean };

const undeclaredAt = (graph: Graph, file: string, module: Module, node: Node): Undeclared | undefined => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression' || node.callee.computed) return undefined;
    const { object, property } = node.callee;
    const [declaration, body] = node.arguments;
    if (property.type !== 'Identifier' || property.name !== 'create' || body === undefined || declaration === undefined || !isSystem(module, object)) return undefined;
    const names = propertiesOf(graph, file, declaration);
    if (names === undefined || !names.has('components') || [...names].some(name => declaring.has(name))) return undefined;
    return { call: node, inPlace: declaration.type === 'ObjectExpression' && declaration.properties.every(property => property.type === 'Property') };
};

/**
 * Systems over rows are kernels by default: one without WASM says how it runs, `kernel: false` as written or
 * `kernel: true` as a JS kernel. `withoutWasmOf` is asked only of files with systems that don't say. One whose
 * declaration can't be read here (`propertiesOf`) may say, so it isn't reported.
 */
export const checkKernels = async ({ graph, violate }: Context, withoutWasmOf: WithoutWasmOf): Promise<void> => {
    for (const file of graph.tsPaths) {
        const component = graph.componentOf(file);
        if (isTest(file) || file.endsWith('.d.ts') || (component !== undefined && isTestFeature(component, graph.layers))) continue;
        const module = graph.moduleOf(file);
        const undeclared: Undeclared[] = [];
        walk(module, node => {
            const found = undeclaredAt(graph, file, module, node);
            if (found !== undefined) undeclared.push(found);
        });
        if (undeclared.length === 0) continue;
        const reasons = await withoutWasmOf(file);
        for (const { call, inPlace } of undeclared) {
            const given = reasons.get(call.start);
            if (given === undefined) continue;
            const reason = inPlace ? given : 'its declaration isn\'t all written in its call, where the build reads it';
            const parent = module.parents.get(call);
            const name = parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? `system \`${parent.id.name}\`` : `a system (line ${lineOf(module, call)})`;
            violate(file, 'system-without-wasm', `${name} has no WASM: ${reason}.`,
                'Write its body so WASM can run it, moving what WASM lacks into a small system of its own; or say how it runs: `kernel: false`, as written, where it can\'t be a kernel, as one reading an object or the DOM, or `kernel: true` where a JS kernel is right.');
        }
    }
};

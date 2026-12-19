// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import { isTest } from '../graph.js';
import type { Graph } from '../graph.js';
import type { Node } from '../syntax.js';
import type { Context } from './context.js';
import { bindingOrigin } from './systems.js';

/** A type or interface a file exports, by its declaration. */
type Declared = { readonly file: string; readonly name: string; readonly declaration: ESTree.TSTypeAliasDeclaration | ESTree.TSInterfaceDeclaration };

/** Whether a type, as written, is an object type: a type literal, a mapped type, or a union or intersection holding one. */
const isObjectType = (type: Node): boolean => {
    switch (type.type) {
        case 'TSTypeLiteral': case 'TSMappedType': return true;
        case 'TSParenthesizedType': return isObjectType(type.typeAnnotation);
        case 'TSUnionType': case 'TSIntersectionType': return type.types.some(isObjectType);
        default: return false;
    }
};

/** `MapNode` as `map-node`, the folder a TypeSpace of that name is. */
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();

/** The types and interfaces the source's files export, but the type of a TypeSpace's `<name>.ts`, tests and `.d.ts` files. */
const declaredTypes = (graph: Graph): Declared[] => graph.tsPaths.flatMap(file => {
    if (graph.componentOf(file) === undefined || isTest(file) || file.endsWith('.d.ts') || graph.typeSpaceFile(file) !== undefined) return [];
    return graph.moduleOf(file).program.body.flatMap((statement): Declared[] => {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : null;
        if (declaration?.type !== 'TSTypeAliasDeclaration' && declaration?.type !== 'TSInterfaceDeclaration') return [];
        return [{ file, name: declaration.id.name, declaration }];
    });
});

/** The first parameter of each top-level function a file declares, as written or as a `const`'s arrow or function expression. */
const firstParameters = (graph: Graph, file: string): ESTree.ParamPattern[] => graph.moduleOf(file).program.body.flatMap(statement => {
    const declaration = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement;
    if (declaration?.type === 'FunctionDeclaration') return declaration.params.slice(0, 1);
    if (declaration?.type !== 'VariableDeclaration') return [];
    return declaration.declarations.flatMap(declarator => {
        const init = declarator.init;
        return init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression' ? init.params.slice(0, 1) : [];
    });
});

/** The types, by `file#name`, that functions of each component take first, by component. */
const takenFirst = (graph: Graph): ReadonlyMap<string, ReadonlySet<string>> => {
    const found = new Map<string, Set<string>>();
    for (const file of graph.tsPaths) {
        const component = graph.componentOf(file);
        if (component === undefined || isTest(file) || file.endsWith('.d.ts')) continue;
        for (const parameter of firstParameters(graph, file)) {
            const annotation = 'typeAnnotation' in parameter ? parameter.typeAnnotation?.typeAnnotation : undefined;
            if (annotation?.type !== 'TSTypeReference' || annotation.typeName.type !== 'Identifier') continue;
            const origin = bindingOrigin(graph, file, annotation.typeName.name);
            if (origin !== undefined) found.set(component, (found.get(component) ?? new Set()).add(`${origin.file}#${origin.name}`));
        }
    }
    return found;
};

/**
 * A type with operations is a TypeSpace: an object type, or one a function of its component takes first, that a file
 * exports, in a layer's root or anywhere inside it, is the type of a TypeSpace's `<name>.ts`.
 */
export const checkTypeSpaceTypes = ({ graph, violate }: Context): void => {
    const operations = takenFirst(graph);
    for (const { file, name, declaration } of declaredTypes(graph)) {
        const object = declaration.type === 'TSInterfaceDeclaration' || isObjectType(declaration.typeAnnotation);
        const component = graph.componentOf(file);
        const operated = component !== undefined && (operations.get(component)?.has(`${file}#${name}`) ?? false);
        if (!object && !operated) continue;
        const folder = kebab(name);
        violate(file, 'type-outside-typespace', `\`${name}\` is ${object ? 'an object type' : 'a type a function of its component takes first'}, so it has operations: it's a TypeSpace.`,
            `Make it a TypeSpace: \`${folder}/${folder}.ts\` holding \`export type ${name} = ...\` and \`export * as ${name} from "./index.js"\`, the functions over it members of \`${folder}/\`, one a file, re-exported by its index.ts; the component holding it passes it on with \`export * from "./${folder}/${folder}.js"\`, and others import \`${name}\` from that file.`);
    }
};

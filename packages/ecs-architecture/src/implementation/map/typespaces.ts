// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MemberSummary, TypeSpaceSummary } from './folders.js';
import type { Graph } from '../graph.js';
import { docOf, lineOf, statementOf, textOf, type Module, type Node } from '../syntax.js';

/** The type a TypeSpace's `<name>.ts` declares, as written after the `=`; empty when it declares none. */
export const typeOf = (graph: Graph, typeSpace: { readonly file: string; readonly name: string }): string => {
    const module = graph.moduleOf(typeSpace.file);
    for (const statement of module.program.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' && statement.declaration !== null ? statement.declaration : statement;
        if (declaration?.type === 'TSTypeAliasDeclaration' && declaration.id.name === typeSpace.name) return textOf(module, declaration.typeAnnotation);
    }
    return '';
};

/** The types and interfaces a file exports, each by its type as written: an interface's body. */
export const typesOf = (graph: Graph, file: string): MemberSummary[] => {
    const module = graph.moduleOf(file);
    return module.program.body.flatMap((statement): MemberSummary[] => {
        if (statement.type !== 'ExportNamedDeclaration' || statement.declaration === null) return [];
        const declaration = statement.declaration;
        if (declaration.type !== 'TSTypeAliasDeclaration' && declaration.type !== 'TSInterfaceDeclaration') return [];
        const type = textOf(module, declaration.type === 'TSTypeAliasDeclaration' ? declaration.typeAnnotation : declaration.body);
        return [{ name: declaration.id.name, declares: 'type', type, doc: docOf(module, statement), source: textOf(module, statement), file, line: lineOf(module, statement) }];
    });
};

/** A function's signature as written: its type parameters, parameters and return type. */
const signatureOf = (module: Module, fn: Node, start: number): string =>
    fn.type === 'FunctionDeclaration' || fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression'
        ? module.text.slice(start, fn.body?.start ?? fn.end).replace(/=>\s*$/, '').trim()
        : '';

/**
 * The TypeSpace a folder is, with the public declarations its files make: functions, constants and types, but
 * not those already shown as a component, index, archetype, system, element or plugin (`claimed`, by `file#name`).
 */
export const typeSpaceOf = (graph: Graph, path: string, claimed: ReadonlySet<string>): TypeSpaceSummary | undefined => {
    const typeSpace = graph.typeSpaceOf(path);
    if (typeSpace === undefined) return undefined;
    const typeModule = graph.moduleOf(typeSpace.file);
    const typeStatement = typeModule.program.body.find(statement => statement.type === 'ExportNamedDeclaration' && statement.declaration?.type === 'TSTypeAliasDeclaration' && statement.declaration.id.name === typeSpace.name);
    const members = graph.rootFiles(path).flatMap((file): MemberSummary[] => {
        const module = graph.moduleOf(file);
        return module.program.body.flatMap((statement): MemberSummary[] => {
            if (statement.type !== 'ExportNamedDeclaration' || statement.declaration === null) return [];
            const declaration = statement.declaration;
            const common = { doc: docOf(module, statement), source: textOf(module, statement), file, line: lineOf(module, statement) };
            if (declaration.type === 'FunctionDeclaration' && declaration.id !== null && !claimed.has(`${file}#${declaration.id.name}`)) {
                return [{ name: declaration.id.name, declares: 'function', type: signatureOf(module, declaration, declaration.id.end), ...common }];
            }
            if (declaration.type === 'TSTypeAliasDeclaration' && !claimed.has(`${file}#${declaration.id.name}`)) {
                return [{ name: declaration.id.name, declares: 'type', type: textOf(module, declaration.typeAnnotation), ...common }];
            }
            if (declaration.type !== 'VariableDeclaration') return [];
            return declaration.declarations.flatMap((declarator): MemberSummary[] => {
                if (declarator.id.type !== 'Identifier' || claimed.has(`${file}#${declarator.id.name}`)) return [];
                const init = declarator.init ?? undefined;
                const annotated = declarator.id.typeAnnotation === null || declarator.id.typeAnnotation === undefined ? undefined : textOf(module, declarator.id.typeAnnotation.typeAnnotation);
                const type = annotated ?? (init === undefined ? '' : signatureOf(module, init, init.start));
                const own = statementOf(module, declarator);
                return [{ name: declarator.id.name, declares: type.startsWith('(') || type.startsWith('<') ? 'function' : 'constant', type, ...common, doc: docOf(module, own), line: lineOf(module, own) }];
            });
        });
    });
    return {
        name: typeSpace.name, type: typeOf(graph, typeSpace), members,
        doc: typeStatement === undefined ? '' : docOf(typeModule, typeStatement), source: typeStatement === undefined ? '' : textOf(typeModule, typeStatement),
        file: typeSpace.file, line: typeStatement === undefined ? 1 : lineOf(typeModule, typeStatement),
    };
};

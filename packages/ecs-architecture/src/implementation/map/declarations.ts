// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Declaration } from './folders.js';
import { docOf, exportsOf, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { declaratorIn } from './systems.js';

const kinds = { Components: 'component', Resources: 'resource' } as const;

/** The type node of member `name` of a declaration's type literal, `type` of `{ type: string; default: "" }`. */
const memberNodeIn = (literal: Node, name: string): Node | undefined => {
    if (literal.type !== 'TSTypeLiteral') return undefined;
    for (const member of literal.members) {
        if (member.type !== 'TSPropertySignature' || member.key.type !== 'Identifier' || member.key.name !== name) continue;
        return member.typeAnnotation === null ? undefined : member.typeAnnotation.typeAnnotation;
    }
    return undefined;
};

/** The text of member `name` of a declaration's type literal. */
const memberIn = (module: Module, literal: Node, name: string): string | undefined => {
    const found = memberNodeIn(literal, name);
    return found === undefined ? undefined : textOf(module, found);
};

/** The names a `typeof` query reads, `Todo.components` as `["Todo", "components"]`; null for any other type. */
const queriedChain = (node: Node): readonly string[] | null => {
    if (node.type !== 'TSTypeQuery') return null;
    const chain = (name: Node): readonly string[] | null => {
        if (name.type === 'Identifier') return [name.name];
        if (name.type !== 'TSQualifiedName') return null;
        const left = chain(name.left);
        return left === null ? null : [...left, name.right.name];
    };
    return chain(node.exprName);
};

/**
 * What the `Entity<C>` types in a declared type say their entities hold: `typeof` a list, an archetype's or another, by
 * the names it reads, or a tuple of `typeof` component keys, each by the names it reads.
 */
const targetsIn = (module: Module, type: Node): Declaration['targets'] => {
    const lists: (readonly string[])[] = [];
    const keys: (readonly string[])[] = [];
    walk(module, node => {
        if (node.type !== 'TSTypeReference' || node.typeName.type !== 'Identifier' || node.typeName.name !== 'Entity') return;
        const [argument] = node.typeArguments?.params ?? [];
        if (argument === undefined) return;
        const inner = argument.type === 'TSTypeOperator' ? argument.typeAnnotation ?? argument : argument;
        const list = queriedChain(inner);
        if (list !== null) lists.push(list);
        if (inner.type === 'TSTupleType') {
            for (const element of inner.elementTypes) {
                const key = queriedChain(element);
                if (key !== null) keys.push(key);
            }
        }
    }, type);
    return lists.length === 0 && keys.length === 0 ? undefined : { lists, keys };
};

/** A declaration's `reference` trait, as written: `"owner"` or `"weak"`. */
const referenceOf = (text: string | undefined): Declaration['reference'] => {
    switch (text?.replace(/'/g, '"')) {
        case '"owner"': return 'owner';
        case '"weak"': return 'weak';
        default: return undefined;
    }
};

/** What a declaration's `public` trait, as written, lets other modules do: `true` when it's left out. */
const publicOf = (text: string | undefined): Declaration['public'] => {
    switch (text?.replace(/'/g, '"')) {
        case 'false': return false;
        case '"read"': return 'read';
        case '"write"': return 'write';
        default: return true;
    }
};

/**
 * The components and resources a file declares by augmenting `@adobe/ecs`'s `Components` and `Resources`: those keyed
 * by a symbol it exports, or every one with `all`.
 */
export const declarationsOf = (module: Module, file: string, all = false): Declaration[] => {
    const found: Declaration[] = [];
    const exported = new Set(exportsOf(module));
    walk(module, node => {
        if (node.type !== 'TSInterfaceDeclaration' || (node.id.name !== 'Components' && node.id.name !== 'Resources')) return;
        const kind = kinds[node.id.name];
        for (const member of node.body.body) {
            if (member.type !== 'TSPropertySignature' || member.typeAnnotation === null) continue;
            const name = member.key.type === 'Identifier' ? member.key.name : member.key.type === 'Literal' ? String(member.key.value) : undefined;
            const literal = member.typeAnnotation.typeAnnotation;
            const typeNode = memberNodeIn(literal, 'type');
            if (name !== undefined && (all || exported.has(name)) && typeNode !== undefined) {
                const key = declaratorIn(module, name);
                const doc = key === undefined ? '' : docOf(module, statementOf(module, key));
                const targets = targetsIn(module, typeNode);
                const reference = referenceOf(memberIn(module, literal, 'reference'));
                found.push({
                    kind, name, type: textOf(module, typeNode), public: publicOf(memberIn(module, literal, 'public')), exported: exported.has(name), doc, record: textOf(module, member), file, line: lineOf(module, member),
                    ...(targets === undefined ? {} : { targets }), ...(reference === undefined ? {} : { reference }),
                });
            }
        }
    });
    return found;
};

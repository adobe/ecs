// © 2026 Adobe. MIT License. See /LICENSE for details.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { CompiledForm, CompiledOf, CompiledSystem } from '../../map.js';
import type { WithoutWasmOf } from '../check/kernels.js';
import { hasCompilerModule, isFunction, loadCompilerModule } from './build-internals.js';

type Language = 'js' | 'ts' | 'tsx';

/** What one backend gives a system, as the build's `describeSystems` says. */
type Backend =
    | { readonly kind: 'compiled'; readonly code: string }
    | { readonly kind: 'eligible'; readonly code: string; readonly reason: string }
    | { readonly kind: 'registration' | 'none'; readonly reason: string };

/** A system of a module as the build's memory compiler describes it, by the fields read here. */
type Described = { readonly start: number; readonly binding: string | null; readonly runs: string; readonly js: Backend; readonly wasm: Backend; readonly wgsl: Backend };

type Compiled = { readonly systems?: readonly Described[] } | { readonly failure: string };

type MemoryCompiler = {
    readonly compile: (file: string, code: string, kernelUrl: (index: number) => string, options: { readonly describe: boolean }) => Promise<Compiled>;
};

type CreateMemoryCompiler = (host: {
    readonly files: ReadonlyMap<string, string>;
    readonly parse: (code: string, options: { readonly lang: Language }, file?: string) => unknown;
    readonly strip: (code: string, file: string, lang: 'ts' | 'tsx') => { readonly code: string; readonly mappings: string } | { readonly error: string };
    readonly packageRoot: string;
}) => MemoryCompiler;

/** The parser and transformer the app's Vite bundles with, by the fields read here. */
type ParseSync = (file: string, code: string, options: { readonly lang: Language; readonly preserveParens: boolean }) => { readonly program: unknown; readonly errors: readonly { readonly message: string }[] };
type TransformSync = (file: string, code: string, options: { readonly lang: Language; readonly sourcemap: boolean }) => {
    readonly code: string; readonly map?: { readonly mappings: string } | null; readonly errors: readonly { readonly message: string }[];
};

/** The `@adobe/ecs` the app imports: the first `node_modules/@adobe/ecs` above its source folder, by that path. */
const appEcsFolder = (sourceFolder: string): string | undefined => {
    for (let dir = sourceFolder; ; dir = dirname(dir)) {
        const folder = join(dir, 'node_modules', '@adobe', 'ecs');
        if (existsSync(join(folder, 'package.json'))) return folder;
        if (dirname(dir) === dir) return undefined;
    }
};

/**
 * Files by absolute path as the memory compiler reads them: the source folder's from `files`, any other from disk,
 * read as asked for.
 */
class SourceFiles extends Map<string, string> {
    constructor(private readonly sourceFolder: string, private readonly files: Readonly<Record<string, string>>) {
        super();
    }

    override get(path: string): string | undefined {
        if (path.startsWith(`${this.sourceFolder}${sep}`)) {
            const given = this.files[path.slice(this.sourceFolder.length + 1).split(sep).join('/')];
            if (given !== undefined) return given;
        }
        try {
            return statSync(path).isFile() ? readFileSync(path, 'utf8') : undefined;
        } catch {
            // No file there.
            return undefined;
        }
    }

    override has(path: string): boolean {
        return this.get(path) !== undefined;
    }
}

/** A described backend's form in the document; none for a backend that gives the system none. */
const formOf = (backend: Backend): CompiledForm | undefined =>
    backend.kind === 'compiled' ? { state: 'compiled', code: backend.code }
        : backend.kind === 'eligible' ? { state: 'eligible', code: backend.code, reason: backend.reason }
            : backend.kind === 'registration' ? { state: 'registration', reason: backend.reason } : undefined;

/** A described system in the document, or undefined where no backend gives it a form. */
const compiledSystemOf = (system: Described): CompiledSystem | undefined => {
    const js = formOf(system.js), wasm = formOf(system.wasm), wgsl = formOf(system.wgsl);
    if (js === undefined && wasm === undefined && wgsl === undefined) return undefined;
    return { runsOn: system.runs, ...(js === undefined ? {} : { js }), ...(wasm === undefined ? {} : { wasm }), ...(wgsl === undefined ? {} : { wgsl }) };
};

/** Describes a file of the source folder's systems as the build compiles them, or says why it can't. */
type Describe = (file: string) => Promise<readonly Described[] | { readonly failure: string }>;

/**
 * Describes the systems of the source folder at `sourceFolder`, its files' text from `files` (by their posix paths
 * there), with `@adobe/ecs`'s memory compiler; undefined where the app's `@adobe/ecs` has no such compiler or there's
 * no Vite to parse with.
 */
const loadDescribe = async (sourceFolder: string, files: Readonly<Record<string, string>>): Promise<Describe | undefined> => {
    const packageRoot = appEcsFolder(sourceFolder);
    if (packageRoot === undefined || !hasCompilerModule(packageRoot, 'memory-compiler')) return undefined;
    let parseSync: unknown, transformSync: unknown, createMemoryCompiler: unknown;
    try {
        const vite = fileURLToPath(import.meta.resolve('vite'));
        const utils: Record<string, unknown> = await import(pathToFileURL(createRequire(vite).resolve('rolldown/utils')).href);
        ({ parseSync, transformSync } = utils);
        ({ createMemoryCompiler } = await loadCompilerModule(packageRoot, 'memory-compiler'));
    } catch {
        // No Vite, or none bundling with rolldown, to parse with.
        return undefined;
    }
    if (!isFunction<ParseSync>(parseSync) || !isFunction<TransformSync>(transformSync) || !isFunction<CreateMemoryCompiler>(createMemoryCompiler)) return undefined;
    const compiler = createMemoryCompiler({
        files: new SourceFiles(sourceFolder, files),
        packageRoot,
        parse: (code, { lang }, file) => {
            const { program, errors } = parseSync(file ?? 'file.js', code, { lang, preserveParens: false });
            if (errors.length > 0) throw new Error(errors.map(error => error.message).join('\n'));
            return program;
        },
        strip: (code, file, lang) => {
            const { code: stripped, map, errors } = transformSync(file, code, { lang, sourcemap: true });
            return errors.length > 0 ? { error: errors.map(error => error.message).join('\n') } : { code: stripped, mappings: map?.mappings ?? '' };
        },
    });
    return async file => {
        try {
            const compiled = await compiler.compile(join(sourceFolder, file), files[file] ?? '', index => JSON.stringify(`kernel:${index}`), { describe: true });
            return 'failure' in compiled ? compiled : compiled.systems ?? [];
        } catch (error) {
            return { failure: error instanceof Error ? error.message : String(error) };
        }
    };
};

/**
 * What the build compiles each system of the source folder at `sourceFolder` to, its files' text from `files`;
 * undefined where the build can't be read (`loadDescribe`). A file that fails to compile has no systems compiled.
 */
export const loadCompiledOf = async (sourceFolder: string, files: Readonly<Record<string, string>>): Promise<CompiledOf | undefined> => {
    const describe = await loadDescribe(sourceFolder, files);
    if (describe === undefined) return undefined;
    /** What each file's text compiled to, by its path and its text's hash. */
    const cache = new Map<string, ReadonlyMap<string, CompiledSystem>>();
    return async file => {
        const text = files[file];
        if (text === undefined) return new Map();
        const key = `${file}\n${createHash('sha1').update(text).digest('hex')}`;
        const cached = cache.get(key);
        if (cached !== undefined) return cached;
        const systems = new Map<string, CompiledSystem>();
        const described = await describe(file);
        for (const system of 'failure' in described ? [] : described) {
            const found = system.binding === null || systems.has(system.binding) ? undefined : compiledSystemOf(system);
            if (system.binding !== null && found !== undefined) systems.set(system.binding, found);
        }
        cache.set(key, systems);
        return systems;
    };
};

/** Which systems have no WASM, and the files whose systems the build couldn't be asked of, each with why. */
export type WithoutWasm = { readonly of: WithoutWasmOf; readonly unread: ReadonlyMap<string, string> };

/** Which systems of the source folder at `sourceFolder` have no WASM, as the build says, its files' text from `files`. */
export const loadWithoutWasm = async (sourceFolder: string, files: Readonly<Record<string, string>>): Promise<WithoutWasm> => {
    const describe = await loadDescribe(sourceFolder, files);
    const unread = new Map<string, string>();
    return {
        unread,
        of: async file => {
            const described = await describe?.(file) ?? { failure: 'the installed @adobe/ecs has no compiler this version of @adobe/ecs-architecture can ask, or there\'s no Vite to parse with' };
            if ('failure' in described) {
                unread.set(file, described.failure.split('\n')[0] ?? '');
                return new Map();
            }
            return new Map(described.flatMap(({ start, wasm }): [number, string][] => wasm.kind === 'none' ? [[start, wasm.reason]] : []));
        },
    };
};

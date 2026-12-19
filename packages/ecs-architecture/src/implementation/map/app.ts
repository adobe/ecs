// © 2026 Adobe. MIT License. See /LICENSE for details.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../../config.js';
import { architectureOf, type ArchitectureDocument } from '../../map.js';
import { configOf } from '../cli/config-of.js';
import { loadBuildAccess } from './build-access.js';
import { loadCompiledOf } from './build-compiled.js';
import { editorLink, webLinkOf, type Repository } from './links.js';

/** An application's package: its folder, its package.json's `name`, `repository` and configuration, and its source folder. */
export type App = {
    readonly folder: string;
    readonly name: unknown;
    readonly title: string;
    readonly repository?: Repository;
    readonly config: Config;
    readonly source: string;
};

/** The package at `folder`, or what's wrong with it. */
export const appAt = (folder: string): App | string => {
    const path = join(folder, 'package.json');
    if (!existsSync(path)) return `No package.json in ${folder}: run ecs-architecture in the app's package folder.`;
    const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const field = (key: string): unknown => (typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, key) : undefined);
    const value = field('ecsArchitecture');
    const config = value === undefined ? {} : configOf(value);
    if (typeof config === 'string') return config;
    const name = field('name'), repository = repositoryOf(field('repository'));
    return {
        folder, name, title: typeof name === 'string' ? name : basename(folder), config, source: join(folder, config.source ?? 'src'),
        ...(repository === undefined ? {} : { repository }),
    };
};

/** A package.json's `repository`, where it's a string or an object with a string `url`. */
const repositoryOf = (value: unknown): Repository | undefined => {
    if (typeof value === 'string') return value;
    if (typeof value !== 'object' || value === null) return undefined;
    const url: unknown = Reflect.get(value, 'url'), directory: unknown = Reflect.get(value, 'directory');
    return typeof url !== 'string' ? undefined : typeof directory === 'string' ? { url, directory } : { url };
};

/** The package folder holding `folder`: the nearest at or above it with a package.json. */
export const packageFolderOf = (folder: string): string | undefined => {
    for (let dir = folder; ; dir = dirname(dir)) {
        if (existsSync(join(dir, 'package.json'))) return dir;
        if (dirname(dir) === dir) return undefined;
    }
};

/** Every `.ts` and `.md` file under `folder`, by its posix path there, but those in `node_modules` and dot folders. */
export const filesOf = (folder: string): Record<string, string> => {
    const files: Record<string, string> = {};
    const visit = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const path = join(dir, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile() && /\.(ts|md)$/.test(entry.name)) files[relative(folder, path).split(sep).join('/')] = readFileSync(path, 'utf8');
        }
    };
    if (existsSync(folder)) visit(folder);
    return files;
};

/**
 * An app's document, its nodes linked to their source: in VS Code, or, for `web`, on the web where the package names
 * its repository; not at all where it doesn't.
 */
export const documentOfApp = async (app: App, web: boolean): Promise<ArchitectureDocument> => {
    const source = web ? webLinkOf(app.repository, app.folder, app.source) : editorLink(app.source);
    const files = filesOf(app.source);
    const document = await architectureOf(files, app.title, app.config, await loadBuildAccess(), await loadCompiledOf(app.source, files));
    return source === undefined ? document : { ...document, links: { source } };
};

/** The viewer this package builds into `dist/viewer`, which draws every map; undefined until it's built. */
export const viewerFolder = (): string | undefined => {
    const own = packageFolderOf(dirname(fileURLToPath(import.meta.url)));
    const viewer = own === undefined ? undefined : join(own, 'dist', 'viewer');
    return viewer !== undefined && existsSync(join(viewer, 'index.html')) ? viewer : undefined;
};

/** The script setting `globalThis.architectureMap` to a document, the `map.js` the viewer's page loads. */
export const mapScript = (document: ArchitectureDocument): string => `globalThis.architectureMap = ${JSON.stringify(document)};\n`;

/** Script text as an inline `<script>` holds it: no `</script` or `<!--` that would end or confuse the element. */
const inlineScript = (script: string): string => script.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

/**
 * The map as one self-contained page: the viewer's page with its styles, `map.js` and the viewer's script written in
 * place, so it opens from disk or from a single uploaded file. The document is JSON with `<` escaped, so no text in it
 * ends its script.
 */
export const singleFileMap = (viewer: string, document: ArchitectureDocument): string => {
    const page = readFileSync(join(viewer, 'index.html'), 'utf8');
    const css = readFileSync(join(viewer, 'viewer.css'), 'utf8');
    const script = readFileSync(join(viewer, 'viewer.js'), 'utf8');
    const map = `globalThis.architectureMap = ${JSON.stringify(document).replace(/</g, '\\u003c')};\n`;
    return page
        .replace(/<link rel="stylesheet" href="\.\/viewer\.css">/, () => `<style>\n${css.replace(/<\/(style)/gi, '<\\/$1')}</style>`)
        .replace(/<script src="\.\/map\.js"><\/script>/, () => `<script>${map}</script>`)
        .replace(/<script src="\.\/viewer\.js"><\/script>/, () => `<script>${inlineScript(script)}</script>`);
};

/** Writes a map into `out`: the viewer's files from `viewer` and `map.js`, the document. */
export const writeMap = (out: string, viewer: string, document: ArchitectureDocument): void => {
    mkdirSync(out, { recursive: true });
    for (const entry of readdirSync(viewer, { withFileTypes: true })) if (entry.isFile()) copyFileSync(join(viewer, entry.name), join(out, entry.name));
    writeFileSync(join(out, 'map.js'), mapScript(document));
};

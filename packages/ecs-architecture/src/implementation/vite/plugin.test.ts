// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { viewerFolder } from '../map/app.js';
import { plugin } from './plugin.js';

const folders: string[] = [];
const servers: ViteDevServer[] = [];
afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A component's file declaring `name`. */
const component = (name: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: number };\n    }\n}\n`;

/** The page of the viewer this package builds, which every map is drawn by. */
const viewerPage = (): string => {
    const viewer = viewerFolder();
    if (viewer === undefined) throw new Error('Build @adobe/ecs-architecture first: its tests draw maps with its built viewer.');
    return readFileSync(join(viewer, 'index.html'), 'utf8');
};

/** An app's package, its page in `src`. */
const appFolder = (): string => {
    // The temporary folder as Vite resolves it, through any link, as macOS's is.
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'ecs-architecture-vite-')));
    folders.push(folder);
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'app', repository: { url: 'https://github.com/adobe/things', directory: 'apps/app' } }));
    mkdirSync(join(folder, 'src', 'features', 'thing', 'model'), { recursive: true });
    writeFileSync(join(folder, 'src', 'index.html'), '<!doctype html><script type="module" src="./main.ts"></script>\n');
    writeFileSync(join(folder, 'src', 'main.ts'), 'document.title = "app";\n');
    writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'index.ts'), "export * from './component.thing.js';\n");
    writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'component.thing.ts'), component('thing'));
    return folder;
};

const built = async (folder: string): Promise<void> => {
    await build({ root: join(folder, 'src'), configFile: false, logLevel: 'silent', plugins: plugin(), build: { outDir: join(folder, 'dist'), emptyOutDir: true } });
};

describe('Architecture.plugin', () => {
    it('writes the map beside the build, linking to the source on GitHub', async () => {
        const folder = appFolder();
        await built(folder);
        expect(existsSync(join(folder, 'dist', 'index.html'))).toBe(true);
        expect(readFileSync(join(folder, 'dist', 'architecture', 'index.html'), 'utf8')).toBe(viewerPage());
        const script = readFileSync(join(folder, 'dist', 'architecture', 'map.js'), 'utf8');
        expect(script).toMatch(/^globalThis\.architectureMap = \{"format":1,"name":"app"/);
        expect(script).toContain('"links":{"source":"https://github.com/adobe/things/blob/main/apps/app/src/{file}#L{line}"}');
        expect(script).toContain('component:features/thing/model/component.thing.ts#thing');
        expect(script).not.toContain(folder);
    });

    it('writes the map alone for a package with no page, a library, and nothing of a build', async () => {
        const folder = appFolder();
        rmSync(join(folder, 'src', 'index.html'));
        rmSync(join(folder, 'src', 'main.ts'));
        await built(folder);
        expect(readFileSync(join(folder, 'dist', 'architecture', 'map.js'), 'utf8')).toContain('component:features/thing/model/component.thing.ts#thing');
        expect(readdirSync(join(folder, 'dist'))).toEqual(['architecture']);
    });

    it('leaves the map out when it\'s off', async () => {
        expect(plugin({ map: false }).some(each => each.name === 'ecs-architecture-map')).toBe(false);
    });

    it('serves the map in dev, linking to VS Code, and tells open maps when the source changes', async () => {
        const folder = appFolder();
        const server = await createServer({ root: join(folder, 'src'), configFile: false, logLevel: 'silent', plugins: plugin(), server: { port: 0 } });
        servers.push(server);
        await server.listen();
        const address = server.httpServer?.address();
        const origin = `http://localhost:${typeof address === 'object' && address !== null ? address.port : 0}`;
        const redirected = await fetch(`${origin}/architecture?view=x`, { redirect: 'manual' });
        expect(redirected.headers.get('location')).toBe('/architecture/?view=x');
        expect(await (await fetch(`${origin}/architecture/`)).text()).toBe(viewerPage());
        expect((await fetch(`${origin}/architecture/viewer.js`)).headers.get('content-type')).toBe('text/javascript');
        const script = await (await fetch(`${origin}/architecture/map.js`)).text();
        expect(script).toContain(`"links":{"source":"vscode://file${join(folder, 'src')}/{file}:{line}"}`);
        expect(script).toContain('globalThis.architectureLive = "/architecture/events";');
        expect(script).not.toContain('#other');

        const stream = await fetch(`${origin}/architecture/events`);
        const reader = stream.body?.getReader();
        await reader?.read();
        writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'component.other.ts'), component('other'));
        // A watcher may still be starting as the server listens, missing a first write, as on Linux: write until it's seen.
        const decoder = new TextDecoder();
        let received = '';
        let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
        for (let attempt = 0; !received.includes('data: change') && attempt < 40; attempt++) {
            writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'index.ts'),
                `export * from './component.thing.js';\nexport * from './component.other.js';\n// ${attempt}\n`);
            pending ??= reader?.read();
            const result = await Promise.race([pending, new Promise<undefined>(resolve => setTimeout(resolve, 500))]);
            if (result === undefined) continue;
            pending = undefined;
            received += decoder.decode(result.value);
        }
        expect(received).toContain('data: change');
        await reader?.cancel();
        expect(await (await fetch(`${origin}/architecture/map.js`)).text()).toContain('component.other.ts#other');
    });
});

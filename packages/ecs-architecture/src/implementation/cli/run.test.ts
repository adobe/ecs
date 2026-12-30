// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { viewerFolder } from '../map/app.js';
import { run } from './run.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A repository holding an app package at `app/`, with `files` in its source folder. */
const repository = (files: Readonly<Record<string, string>>, manifest: object = {}): string => {
    const root = mkdtempSync(join(tmpdir(), 'ecs-architecture-'));
    folders.push(root);
    mkdirSync(join(root, '.git'));
    const app = join(root, 'app');
    mkdirSync(app);
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', ...manifest }));
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(app, 'src', path)), { recursive: true });
        writeFileSync(join(app, 'src', path), text);
    }
    return root;
};

const valid = {
    'features/thing/model/README.md': '# model\n\nThe things.\n',
    'features/thing/model/index.ts': "export * from './component.thing.js';\n",
    'features/thing/model/component.thing.ts': '/** A thing. */\nexport const thing = Symbol();\n',
    'features/main/model/README.md': '# model\n\nThe app.\n',
    'features/main/model/index.ts': 'export {};\n',
    'features/main/model/entry.page.ts': "import { thing } from '../../thing/model/index.js';\n\nconsole.log(thing);\n",
};

describe('ecs-architecture check', () => {
    it('reports a source that follows the standard, and exits 0', async () => {
        const root = repository(valid);
        expect(await run(['check'], join(root, 'app'))).toEqual({ output: 'architecture ok: 6 files, no violations\n', code: 0 });
    });

    it('reports each violation with its fix, as text or as GitHub annotations by the file\'s path in the repository, and exits 1', async () => {
        const root = repository({ ...valid, 'stray.ts': 'export {};\n' });
        const text = await run(['check'], join(root, 'app'));
        expect(text.code).toBe(1);
        expect(text.output).toContain('stray.ts\n  [src-root-files]');
        const github = await run(['check', '--format', 'github'], join(root, 'app'));
        expect(github.output).toMatch(/^::error file=app\/src\/stray.ts,title=src-root-files::stray.ts is in the root/);
        expect(JSON.parse((await run(['check', '--format', 'json'], join(root, 'app'))).output)).toEqual([expect.objectContaining({ file: 'stray.ts', rule: 'src-root-files' })]);
    });

    it('writes the map too with --map, as map does, whether or not anything breaks the standard', async () => {
        const root = repository(valid);
        const app = join(root, 'app');
        expect(await run(['check', '--map'], app, {})).toEqual({ output: `architecture ok: 6 files, no violations\nwrote ${join('dist', 'architecture', 'index.html')}\n`, code: 0 });
        expect(existsSync(join(app, 'dist', 'architecture', 'map.js'))).toBe(true);
        const broken = repository({ ...valid, 'stray.ts': 'export {};\n' });
        const reported = await run(['check', '--map', '--out', 'site'], join(broken, 'app'), {});
        expect(reported.code).toBe(1);
        expect(existsSync(join(broken, 'app', 'site', 'map.js'))).toBe(true);
        const json = await run(['check', '--format', 'json', '--map'], app, {});
        expect(JSON.parse(json.output)).toEqual([]);
    });

    it('reads its configuration from package.json, and says what\'s wrong with it', async () => {
        const root = repository({ ...valid, 'features/thing/model/component.thing.ts': '/** A thing. */\nexport const thing = Symbol();\n' }, { ecsArchitecture: { kinds: ['component'] } });
        expect((await run(['check'], join(root, 'app'))).code).toBe(0);
        const wrong = repository(valid, { ecsArchitecture: { kind: [] } });
        expect(await run(['check'], join(wrong, 'app'))).toEqual({ output: '"ecsArchitecture.kind" isn\'t a setting: source, layers, kinds, maxLines, headless, banned or agents.\n', code: 2 });
    });
});

describe('ecs-architecture check, of systems over rows', () => {
    const component = (name: string, type: string): string =>
        `/** A ${name}. */\nexport const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: ${type} };\n    }\n}\n`;
    /** An app whose `label` and `weight` are apart from the system `step`, of this declaration's start and body. */
    const app = (kernel: string, body: string, installed = true): string => {
        const root = repository({
            ...valid,
            'features/thing/model/index.ts': "export * from './component.label.js';\nexport * from './component.weight.js';\nexport * from './system.step.js';\n",
            'features/thing/model/component.label.ts': component('label', 'string'),
            'features/thing/model/component.weight.ts': component('weight', 'number'),
            'features/thing/model/system.step.ts': `import { System } from '@adobe/ecs';\nimport { label } from './component.label.js';\nimport { weight } from './component.weight.js';\n\n/** Steps. */\nexport const step: System = System.create({ ${kernel}components: { with: [label, weight] } }, (row, { commands }) => {\n    ${body}\n});\n`,
            'features/main/model/entry.page.ts': "import { World } from '@adobe/ecs';\nimport { label, step, weight } from '../../thing/model/index.js';\n\nvoid World.create().run(step);\nconsole.log(label, weight);\n",
        });
        rmSync(join(root, 'app', 'src', 'features', 'thing', 'model', 'component.thing.ts'));
        if (installed) {
            mkdirSync(join(root, 'app', 'node_modules', '@adobe'), { recursive: true });
            symlinkSync(fileURLToPath(new URL('../../../node_modules/@adobe/ecs', import.meta.url)), join(root, 'app', 'node_modules', '@adobe', 'ecs'));
        }
        return join(root, 'app');
    };
    const ok = { output: 'architecture ok: 8 files, no violations\n', code: 0 };

    it('reports one without WASM, with the reason of the app\'s @adobe/ecs, by the types of other modules\' components', async () => {
        const text = await run(['check'], app('', 'row[weight] = row[label].length; void commands;'));
        expect(text.output).toContain("features/thing/model/system.step.ts\n  [system-without-wasm] system `step` has no WASM: its body isn't a kernel: ");
        expect(text.output).toContain('1 violation(s)');
        expect(text.code).toBe(1);
        const spawning = await run(['check'], app('', 'if (row[weight] > 1) commands.spawn([weight])({ [weight]: 1 });'));
        expect(spawning.output).toContain('system `step` has no WASM: it spawns entities');
    });

    it('takes one with WASM, and one that says how it runs', async () => {
        expect(await run(['check'], app('', 'row[weight] = row[weight] * 2;'))).toEqual(ok);
        expect(await run(['check'], app('kernel: false, ', 'row[weight] = row[label].length;'))).toEqual(ok);
        expect(await run(['check'], app('kernel: true, ', 'if (row[weight] > 1) commands.spawn([weight])({ [weight]: 1 });'))).toEqual(ok);
    });

    it('says what it couldn\'t check, and fails nothing for it: without a compiler to ask, or a file that doesn\'t compile', async () => {
        const without = app('', 'row[weight] = row[label].length;', false);
        expect(await run(['check'], without)).toEqual({ output: expect.stringMatching(/^architecture ok: 8 files, no violations\nSystems without WASM weren't checked in 1 file\(s\), such as features\/thing\/model\/system\.step\.ts: the installed @adobe\/ecs has no compiler/), code: 0 });
        expect((await run(['check', '--format', 'github'], without)).output).toMatch(/^::warning title=system-without-wasm::Systems without WASM weren't checked/);
        const notice = expect.stringMatching(/^Systems without WASM weren't checked in 1 file\(s\), such as features\/thing\/model\/system\.step\.ts: .*\n$/);
        expect(await run(['check', '--format', 'json'], without)).toEqual({ output: '[]\n', notice, code: 0 });
        expect(await run(['check', '--format', 'json', '--map'], without, {})).toEqual({ output: '[]\n', notice, code: 0 });
        const broken = await run(['check'], app('', 'row[weight] = 1; });\nexport const other = System.create({ kernel: true, components: { with: [weight] } }, row => { console.log(row[weight]);'));
        expect(broken.output).toContain("Systems without WASM weren't checked in 1 file(s), such as features/thing/model/system.step.ts: ");
    });
});

describe('ecs-architecture agents', () => {
    it('writes the agent files at the repository\'s root from both packages\' rules, and then finds them current', async () => {
        const root = repository(valid);
        writeFileSync(join(root, 'CLAUDE.md'), '# Repository\n');
        const app = join(root, 'app');
        expect((await run(['agents', '--check'], app)).code).toBe(1);
        expect((await run(['agents'], app)).code).toBe(0);
        expect(readFileSync(join(root, 'CLAUDE.md'), 'utf8')).toBe('# Repository\n\n@AGENTS.md\n');
        const system = readFileSync(join(root, '.claude', 'rules', 'ecs', 'system._.ts.md'), 'utf8');
        expect(system).toContain('typed as its interface');
        expect(system).toContain('Say which entities it reads');
        expect(readFileSync(join(root, '.github', 'instructions', 'ecs', 'model', '_.instructions.md'), 'utf8')).toContain('applyTo: "**/model/**"');
        expect(await run(['agents', '--check'], app)).toEqual({ output: 'agent rules ok\n', code: 0 });
    });

    it('writes them in the folder "ecsArchitecture.agents" names, relative to the package, inside a larger repository', async () => {
        const root = repository(valid, { ecsArchitecture: { agents: '..' } });
        const nested = join(root, 'nested');
        mkdirSync(nested);
        const app = join(nested, 'app');
        renameSync(join(root, 'app'), app);
        expect((await run(['agents'], app)).code).toBe(0);
        expect(readFileSync(join(nested, 'AGENTS.md'), 'utf8')).toContain('<!-- ecs-architecture:start -->');
        expect(existsSync(join(root, 'AGENTS.md'))).toBe(false);
        expect(await run(['agents', '--check'], app)).toEqual({ output: 'agent rules ok\n', code: 0 });
    });
});

describe('ecs-architecture map', () => {
    it('copies the viewer\'s build into dist/architecture/ beside map.js, the document', async () => {
        const root = repository(valid);
        const viewer = viewerFolder();
        if (viewer === undefined) throw new Error('Build @adobe/ecs-architecture first: its tests draw maps with its built viewer.');
        const app = join(root, 'app');
        expect(await run(['map'], app, {})).toEqual({ output: `wrote ${join('dist', 'architecture', 'index.html')}\n`, code: 0 });
        expect(readFileSync(join(app, 'dist', 'architecture', 'viewer.js'), 'utf8')).toBe(readFileSync(join(viewer, 'viewer.js'), 'utf8'));
        const script = readFileSync(join(app, 'dist', 'architecture', 'map.js'), 'utf8');
        expect(script).toMatch(/^globalThis\.architectureMap = \{"format":1,"name":"app"/);
        expect(script).toContain(`"links":{"source":${JSON.stringify(`vscode://file${join(app, 'src')}/{file}:{line}`)}}`);
        expect((await run(['map', '--out', 'site'], app, {})).code).toBe(0);
        expect(existsSync(join(app, 'site', 'map.js'))).toBe(true);
    });

    it('writes the map as one page with --single-file: the viewer\'s styles and script and the document in place, nothing ending a script early', async () => {
        const root = repository({ ...valid, 'features/thing/model/component.thing.ts': "/** A thing, not a </script> or <!-- comment. */\nexport const thing = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [thing]: { type: true };\n    }\n}\n" });
        const app = join(root, 'app');
        expect(await run(['map', '--single-file'], app, {})).toEqual({ output: `wrote ${join('dist', 'architecture', 'architecture.html')}\n`, code: 0 });
        expect(readdirSync(join(app, 'dist', 'architecture'))).toEqual(['architecture.html']);
        const page = readFileSync(join(app, 'dist', 'architecture', 'architecture.html'), 'utf8');
        expect(page).not.toMatch(/<link rel="stylesheet"|<script src=/);
        expect(page).toContain('<style>');
        expect(page).toContain('globalThis.architectureMap = {"format":1,"name":"app"');
        expect(page).toContain('A thing, not a \\u003c/script> or \\u003c!-- comment.');
        // Its scripts end only where the page ends each.
        expect(page.match(/<\/script>/g)).toHaveLength(2);
    });

    it('writes the document alone with --json, to an absolute path as given', async () => {
        const root = repository(valid);
        const app = join(root, 'app');
        expect(await run(['map', '--json'], app)).toEqual({ output: `wrote ${join('dist', 'architecture.json')}\n`, code: 0 });
        expect(JSON.parse(readFileSync(join(app, 'dist', 'architecture.json'), 'utf8'))).toMatchObject({ format: 1, name: 'app', root: 'folder:.' });
        const elsewhere = join(root, 'elsewhere', 'map.json');
        expect((await run(['map', '--json', elsewhere], app)).code).toBe(0);
        expect(existsSync(elsewhere)).toBe(true);
    });

    it('links to the repository on GitHub with --web or CI set, and not at all without a repository', async () => {
        const root = repository(valid, { repository: { type: 'git', url: 'git+https://github.com/adobe/things.git', directory: 'packages/app' } });
        const app = join(root, 'app');
        const linksOf = (): unknown => JSON.parse(readFileSync(join(app, 'dist', 'architecture.json'), 'utf8')).links;
        await run(['map', '--json', '--web'], app, {});
        expect(linksOf()).toEqual({ source: 'https://github.com/adobe/things/blob/main/packages/app/src/{file}#L{line}' });
        await run(['map', '--json'], app, { CI: 'true' });
        expect(linksOf()).toEqual({ source: 'https://github.com/adobe/things/blob/main/packages/app/src/{file}#L{line}' });
        const bare = join(repository(valid), 'app');
        await run(['map', '--json', '--web'], bare, {});
        expect(JSON.parse(readFileSync(join(bare, 'dist', 'architecture.json'), 'utf8')).links).toBeUndefined();
    });
});

describe('a missing source folder', () => {
    it('is reported, not taken for a source with nothing wrong', async () => {
        const root = repository(valid, { ecsArchitecture: { source: 'lib' } });
        expect(await run(['check'], join(root, 'app'))).toEqual({ output: `No source folder ${join(root, 'app', 'lib')}: set "ecsArchitecture.source" in package.json.\n`, code: 2 });
    });
});

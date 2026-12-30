# Setup

Install `@adobe/ecs` and add its build plugin to Vite:

```ts
import { Compiler } from "@adobe/ecs/compiler";
export default defineConfig({ plugins: [Compiler.plugin()] });
```

The plugin is part of the API, not an optimization. It reads each system's body to infer what the body reads and
writes, compiles kernels, reads the schema of each value from its declared type, and gives every key and system an id.

- A library builds with `Compiler.plugin({ library: true })`, so its build ships the registrations its declarations
  give. It compiles no kernels: the application's build does, for its own and its libraries'. So leave `library` out of
  an application's config, its tests' too, and of a package an application's Vite builds from source.
- Kernels run on workers loaded as separate chunks, so the plugin sets Vite's `worker.format` to `"es"` unless the
  config sets it.

**Cross-origin isolation.** The world shares its memory with workers and WASM, which a page may do only when it's
cross-origin isolated: served over HTTPS or from `localhost`, with two headers. Set them in Vite,
and on the server you deploy to:

```ts
const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
export default defineConfig({ plugins: [Compiler.plugin()], server: { headers }, preview: { headers } });
```

Without them the same systems run, but kernels run as JS on the world's thread, with no WASM and no workers, and
`world.share` and `World.join` fail. `crossOriginIsolated` in the page says which it is. An isolated page loads images,
scripts and frames of other origins only where they allow it.

**What a system runs as.** The build makes kernels of the systems it can, and runs the others as written without a word:
[Kernels](kernels.md) says which, and how to require one. `@adobe/ecs-architecture` shows it for an app: its map, on the
dev server at `/architecture/`, has what each system runs as and its compiled code, and `ecs-architecture check` reports
each system over rows without WASM, with the reason. `ecs-architecture agents` writes this package's rules where coding
agents read them; run it once, and again after an upgrade.

Components and resources are keys, each declared once with its type: [Keys and declarations](keys.md).

**Systems** declare only what their body can't show: the entities they run over, their change filters and
conditions, and their order. Write the body inline in `System.create`, indexing rows and resources by key, so the
plugin can read it.

Each chapter's example is a program whose `main` creates worlds, runs systems on them and logs what they did.

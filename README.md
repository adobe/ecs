# ECS

A high-performance, multithreaded Entity Component System for web-based applications, simulations and games.

**[Read the guide](https://opensource.adobe.com/ecs/samples/#ecs-guide)**: each chapter's program edited, checked and run
in the browser beside its prose.

The [API reference](https://opensource.adobe.com/ecs/api/) documents every type and function.

## Performance

[![Overall ranking against C++ and Rust ECSs, one thread, 1M entities](https://raw.githubusercontent.com/adobe/ecs/main/packages/ecs-benchmark/results/ranking.svg)](https://github.com/adobe/ecs/blob/main/packages/ecs-benchmark/README.md)

The scenarios of a C++ ECS benchmark suite, against EnTT, Flecs, Bevy and others, ranked overall. Every scenario, on
one thread and on many, is on the [performance page](https://github.com/adobe/ecs/blob/main/packages/ecs-benchmark/README.md).

## Packages

### Core

- **[`@adobe/ecs`](packages/ecs)**: the ECS and its build plugin, `@adobe/ecs/compiler`.

### Optional

- **[`@adobe/ecs-gpu`](packages/ecs-gpu)**: WebGPU devices, canvases, render targets, views and frame passes for the
  ECS.
- **[`@adobe/ecs-persistence`](packages/ecs-persistence)**: saving, loading and copying the entities of worlds, as
  binary columns.
- **[`@adobe/ecs-architecture`](packages/ecs-architecture)**: the architecture standard for apps on the ECS, its
  checker, its rules for coding agents, and the viewer of its architecture maps.

### Samples

- **[`ecs-todo-vanillajs`](packages/ecs-todo-vanillajs)**: a todo app whose world drives the DOM through systems,
  with vanilla custom elements.
- **[`ecs-particles-webgpu`](packages/ecs-particles-webgpu)**: particles simulated by kernels, on the CPU and with
  WebGPU.
- **[`ecs-gpu-views`](packages/ecs-gpu-views)**: a world on a worker drawing into two canvases, one with two views.
- **[`ecs-transfers-canvas`](packages/ecs-transfers-canvas)**: sprites drawn on a worker into a canvas moved to it,
  with textures transferred from another worker.
- **[`ecs-guide`](packages/ecs-guide)**: the guide, each example edited in place, checked, compiled and run in the
  browser as it's typed.
- **[`ecs-sample-browser`](packages/ecs-sample-browser)**: the sample browser, a tab for each sample.
- **[`ecs-guide-checks`](packages/ecs-guide-checks)**: the checks every package's guide chapters pass.

## Usage

`npm install @adobe/ecs`. It requires its build plugin, which registers the declarations and compiles the systems:

```ts
// vite.config.ts
import { Compiler } from "@adobe/ecs/compiler";
export default defineConfig({ plugins: [Compiler.plugin()] });
```

Declare components as TypeScript types, then spawn and run systems in a world:

```ts
import { System, Vec3, World } from "@adobe/ecs";

const position = Symbol();
const velocity = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [position]: { type: Vec3 };
        [velocity]: { type: Vec3 };
    }
}

const spawn = System.create(({ commands }) => {
    commands.spawn([position, velocity])({ [position]: [0, 0, 0], [velocity]: [1, 0, 0] });
});

const move = System.create({ components: { with: [position, velocity] } }, row => {
    row[position] = Vec3.add(row[position], row[velocity]);
});

await using world = World.create();
await world.run(spawn);
await world.run(move);
```

## Development

Requires Node 24 and pnpm.

```sh
pnpm install
pnpm build
pnpm test
pnpm --filter ecs-sample-browser dev   # every sample, in the sample browser
```

## Contributing

See [CONTRIBUTING](.github/CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)

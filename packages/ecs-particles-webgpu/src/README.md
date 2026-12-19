# Particles sample

A million particles over four archetypes, moved by a kernel on the GPU or on the world's workers, and drawn with
WebGPU every frame through `@adobe/ecs-gpu`, which gives the world its device, presents the canvas and keeps it its
size on the page. Over them, 256 comets each draw a trail of 48 points: an array in each comet, `readonly Vec3[]`,
which a GPU kernel moves along each frame in place, colored from a palette resource, `readonly Vec4[]`, both read by
the render system's shader through their array accessors. The page needs a browser with WebGPU.

`pnpm dev` in this package serves it alone; `pnpm dev` in `ecs-sample-browser` serves it in the sample browser, as the GPU
Particles tab. The overlay's links switch modes: `?mode=gpu` moves particles on the GPU, `cpu` on workers, uploading
positions for drawing each frame, and `static` only draws; `?count=` sets how many to spawn, a quarter of them drawn.

## Files

```
index.html            the page: a canvas and the overlay; it loads features/main/view/entry.page.ts
features/main/        the app: starts the world on a device, attaches the canvas as a surface, spawns its view and
                      the particles, and runs a frame per animation frame
features/particles/   the particles: their data, spawning and moves (model), and drawing them into every view (view)
features/comets/      comets: their trails, arrays a GPU kernel advances, and the palette resource (model), and
                      drawing the trails from both arrays into every view (view)
features/falling/     a smaller simulation, falling particles moved by kernels, which its test checks
```

## Tests

- `features/comets/model/index.test.ts`, in node: a trail moves a point along each frame, its head by its heading.
- `features/comets/view/index.test.ts`: the draw's shader reads a comet's trail by row and index, and the palette by index.
- The sample browser's `site.page.test.ts` runs the page, where a GPU is, and reads a comet's trail back after frames.
- `features/falling/model/index.test.ts`, in node: the falling particles' frames match the same simulation in plain JavaScript.
- `build.test.ts`: the page builds as an application, with the world's worker and each kernel's `create` in a chunk
  of its own.
- `architecture.test.ts`: the source follows the architecture standard, and the repository's agent rules are up to
  date.

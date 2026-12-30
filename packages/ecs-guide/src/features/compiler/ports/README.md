# ports

The compiler's side of its worker: `handle` compiles each run as `Compiler.plugin()` does, protects it from loops that
never end, and puts its files in the cache the service worker serves. Only the worker's entry loads it. It reaches into
the ECS's own sources, as the guide's README lists.

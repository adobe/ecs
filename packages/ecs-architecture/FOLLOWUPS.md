# ecs-architecture follow-ups

Open items awaiting a decision or work. Remove an item once it's decided or done.

## The build's description of systems

- **A public `Compiler.describe`:** the map reads what each system reads, writes, adds, removes and deletes from the
  build's inference by loading `@adobe/ecs`'s compiled internals by path (`implementation/map/build-access.ts`), and
  what each compiles to, as `check` reads which have no WASM, through the memory compiler's `describe`
  (`implementation/map/build-compiled.ts`). The published package has those internals too, but any version may change
  them, so this package works only with the version its peer dependency names. A small public `Compiler.describe` in
  `@adobe/ecs/compiler` should give each system's accesses and compiled forms, for the map and `check` to read instead.
- **Spawns of an indexed list:** the build reports nothing for `commands.spawn(archetypes[i % 4])`, so what such a
  spawn adds is missing (the particles sample's `mass`).
- **Spawns in helpers:** spawns a system makes through a helper function, such as the voxel editor's `plan-world`,
  aren't attributed to the system, so its archetype shows no spawner.
- **Handlers that chain runs:** a listener that runs systems through `.then(...)` chains or helper functions is followed
  only for the runs written in its handler.

## The Vite plugin

- **Violations in the overlay:** report `ecs-architecture check` violations in the dev server's overlay from
  `Architecture.plugin()`.

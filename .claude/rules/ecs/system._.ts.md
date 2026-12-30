---
paths:
  - "**/system.*.ts"
---
<!-- Written by `ecs-architecture agents` from the rules of @adobe/ecs-architecture and @adobe/ecs: run it again, never edit. -->

- Export it typed as its interface: `export const name: System = System.create(...)`, with type arguments only for input and result (`System<{ readonly amount: number }, Entity>`, `void` for no input).
- A system over rows without WASM says how it runs, or `check` reports it, `system-without-wasm`, with the compiler's reason: change the body if you can, else `kernel: false`, or `kernel: true` where a JS kernel is right.
- The world reaches it only if something in the source lists it: its layer's plugin's `systems`, a composite, or `world.run`/`world.add`; a test doesn't count. A layer's root holds only systems others add, run or order against; the rest are parts of their plugin, in `plugin/`, or of a composite, in `system.<name>/`.
- A model system never names a view system: put the `before`/`after` on the view system, or order both against a phase.
- A changes, exited or entered system is typed `System<never>`, which `run` never takes; compose it with the system making what it reacts to.
- Prefer pure functions and immutable values: change a component or resource by assigning a new value rather than changing an object or array read from one in place, which change filters can't see; handles, such as elements, are the usual exception. Small values are cheap to replace, and the compiler avoids allocating where it can, so mutate for speed only where a benchmark shows the need.
- Never write `Query.create` or `Query.and` in place in a declaration: write its `with`, `not` and `where` there, or spread a query a `query.<name>.ts` exports.
- Say which entities it reads in its declaration, `components: { with, not, where }`; where several share one, declare a `Query.create` once, as a module constant, and spread it: `components: { ...visible, changed: [done] }`. Define an `Index` only to look up by key, or to read a set from inside another system's body: every structural change updates it.
- A system that only reads is `readonly: true`; `changed: [x]` skips rows whose `x` didn't change, `resources: { is: [r] }` waits for a resource.
- Spawn, despawn, add and remove through `commands`; they apply at the next sync point. Order systems with `before`, `after` and `during`, never by list position.
- A system over rows is a kernel, compiled to WASM, when its body uses only numbers, booleans, tuples, structs and arrays of them, math and pure functions. `kernel: "wasm"` requires WASM, `kernel: true` accepts JS, and `kernel: false` runs the body as written, for one using strings, objects or the DOM, or writing a resource. Without cross-origin isolation, all run as JS.
- Write a kernel's vectors whole, `row[position] = Vec3.add(row[position], row[velocity])`: they allocate nothing. Never make a closure or `Map` per row, nor, in a body run as written, an array or object.
- WASM runs `despawn`, `remove`, and an `add` giving at most one number, but not as a body's only, unconditional command. That body, and a spawn or other `add`, in a small system of its own, is `kernel: true`.
- `System.entered` acquires what a component names once an entity starts matching; `System.exited` releases it when the entity stops matching, despawns, the system is removed or the world is disposed; `System.changes` sees each sync point's change set through `changes.previous` and `changes.next`. All three run only while added: list a release beside what creates it, in one `systems` list or composite. `run` takes none of them.

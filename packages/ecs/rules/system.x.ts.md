---
glob: "**/system.*.ts"
---
- Say which entities it reads in its declaration, `components: { with, not, where }`; where several share one, declare a `Query.create` once, as a module constant, and spread it: `components: { ...visible, changed: [done] }`. Define an `Index` only to look up by key, or to read a set from inside another system's body: every structural change updates it.
- A system that only reads is `readonly: true`; `changed: [x]` skips rows whose `x` didn't change, `resources: { is: [r] }` waits for a resource.
- Spawn, despawn, add and remove through `commands`; they apply at the next sync point. Order systems with `before`, `after` and `during`, never by list position.
- A system over rows is a kernel, compiled to WASM, when its body uses only numbers, booleans, tuples, structs and arrays of them, math and pure functions. `kernel: "wasm"` requires WASM, `kernel: true` accepts JS, and `kernel: false` runs the body as written, for one using strings, objects or the DOM, or writing a resource. Without cross-origin isolation, all run as JS.
- Write a kernel's vectors whole, `row[position] = Vec3.add(row[position], row[velocity])`: they allocate nothing. Never make a closure or `Map` per row, nor, in a body run as written, an array or object.
- WASM runs `despawn`, `remove`, and an `add` giving at most one number, but not as a body's only, unconditional command. That body, and a spawn or other `add`, in a small system of its own, is `kernel: true`.
- `System.entered` acquires what a component names once an entity starts matching; `System.exited` releases it when the entity stops matching, despawns, the system is removed or the world is disposed; `System.changes` sees each sync point's change set through `changes.previous` and `changes.next`. All three run only while added: list a release beside what creates it, in one `systems` list or composite. `run` takes none of them.

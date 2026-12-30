---
glob: "**/resource.*.ts"
---
- A key is a top-level `Symbol()` with no description, its traits declared beside it: `declare module "@adobe/ecs" { interface Resources { [filter]: { type: Filter; default: "all" } } }`.
- What systems over many rows read is numbers and booleans, alone or in tuples, structs, arrays (`readonly F32[]`) or a typed array of a fixed `length`: a `Map`, `Set`, string or object in a resource keeps every system reading it from being a kernel. A kernel writes a resource only by `reduce`, or an array's elements in place.
- A resource a system waits for is typed `T | null` and read with `resources: { is: [key] }`. A DOM object is `thread: "main"`.

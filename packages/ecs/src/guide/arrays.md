# Arrays

A component or resource whose type is a variable-length array of numbers, such as [`readonly F32[]`](arrays.ts#L15) or
`readonly number[]`, is an *array of numbers*: its elements are stored as the type declares them, an `F32` in four
bytes, an integer as narrow as its range, a `number` in eight, and wrapped as a typed array of that type wraps them:
[`peaks`](arrays.ts#L16), `readonly U8[] | null`, holds 300 as 44. One of structs, such as
[`readonly Hit[]`](arrays.ts#L17), `readonly Vec3[]` or `readonly boolean[]`, is an *array of structs*: each element
laid out as a struct component's value is, its members at fixed offsets. Either may be `null`. An array of anything
else, of strings, objects or structs holding an `Entity` among them, is an object.

Arrays live in shared memory, as strings do, so every thread reads them, and they take no `thread`: a declaration
giving one is rejected. A joined thread [reads them](arrays.ts#L90-L93) where the world wrote them.

A system is given an array as a *view* of its elements in place, without a copy: an array of numbers as a typed array.

- A system that only reads it sees it read-only, `readonly F32[]`, and its structs' members too.
- A system that writes it may [write its elements in place](arrays.ts#L31-L36), `values[i] = ...`, and an array of
  structs' [members](arrays.ts#L39-L42), `values[i].gain = ...`, each such write storing that member alone; either
  marks its row changed, once however many it writes. Elements in place are all it changes: its length stays as it is,
  so `push`, `pop`, `splice`, `concat` and assigning `length` are type errors, and failures of the build where types
  don't catch them. A write past the end is dropped.
- A struct, a tuple or a member written whole, `values[i].pan = Vec3.scale(values[i].pan, 2)` as in
  [`widen`](arrays.ts#L45-L48), stores each of its numbers as its member, making no array: a tuple or struct literal,
  and `Vec2`'s, `Vec3`'s and `Vec4`'s `add`, `subtract`, `multiply`, `scale`, `negate`, `min` and `max`, are read per
  number.
- An array replaced whole by a map of itself, `row[hits] = row[hits].map(...)` as [`delay`](arrays.ts#L51-L53) does,
  an array literal, or `Array.from({ length }, f)`, is filled straight into storage, one element's members at a time,
  with no element made: into the array's own where its length stays and what fills it reads only its own element, into
  a new record otherwise. A new length is a whole new value: [`row[samples] = [...row[samples], 0]`](arrays.ts#L57)
  copies the array and stores the 0 into a new record.
- Any other call that makes a new array, such as `filter` or `slice`, or a `map` whose callback the build can't
  follow, gives an array, as the type says. An array of structs' element read whole, `values[i]`, and iterating one,
  give copies, plain objects.

A row system reading and writing elements and members compiles to a kernel, JS and WASM, as
[`halve`](arrays.ts#L31-L36), [`soften`](arrays.ts#L39-L42), [`widen`](arrays.ts#L45-L48) and
[`delay`](arrays.ts#L51-L53) do, a resource's array of structs included, and to WGSL, so `kernel: "gpu"` runs it on
the GPU, which holds each row's array beside its column and reads back what it writes before the CPU reads it. A
GPU kernel keeps an array's length too: only the world's thread gives one a new length. A kernel reads
and writes a number, or a struct's member, as one load or store at its element's offset, and checks an index only
where it can't prove it one of the array's: the loops over `values.length` read and write without a check, while the
write at `values.length` is checked, and dropped. It proves an index by a loop counting up to the length, `for…of`, a
test such as `if (i < values.length)`, or one check of a loop's bound before it. A read past the end is `undefined`, so
`NaN` in arithmetic, unless `??` gives it another value, `values[i] ?? 0`. An element held whole,
`const hit = values[i]`, is a local per member it reads, loaded where it's held. A kernel replaces an array whole only by a map of itself whose callback reads no other
element; a body giving an array any other whole new value, such as [`extend`](arrays.ts#L56-L58), runs as written,
which the build rewrites too: each struct's member it reads or writes at an index, to that member's load or store. The
lens above each system says what it compiles to, and its Compiled tab shows the code.

A render system's shader reads arrays too: naming one in `accessors`, as [`plot`](arrays.ts#L64-L74) names
`accessors: { hit: hits }`, `Gpu.wgsl` gives `hit_length(row)`, the length of a row's array, and the element at an
index, `hit(row, index)`, or for an array of structs a function per member, `hit_pan(row, index)`. A resource that's
an array is read with no row: naming it in the shader's `resources`, as `plot` names `resources: { level: levels }`,
gives `level_length()` and `level(index)`. Each array is in the GPU's copy of the world as an array of 8-byte numbers
can't be, so their elements are declared `F32` or narrower. Drawing an instance a row and a vertex an element, as many
vertices as the longest array has, a vertex shader leaves out those at an index from `hit_length(row)`. What the CPU
wrote is uploaded before the draw, and what a GPU kernel wrote is already there.

A view is valid only while its system runs. The build follows each one through the body, its `const`s and the
functions of its module it's passed to; where one may be kept past the run, by a closure, a return, an outer array or
a function the build can't see, a system that only reads it [keeps a copy](arrays.ts#L85-L87), an array, and in a
system that writes it, the build fails, since what it holds is the storage itself: copy it with `Array.from(values)` or
`[...values]` to keep it, an array of its numbers, or of plain objects for structs. `Array.from(values, f)` keeps what
`f` makes of each element and its index. Outside systems, as in tables, a value is always an array, of plain objects
for structs.

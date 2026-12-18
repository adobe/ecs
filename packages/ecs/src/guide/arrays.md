# Arrays

A component or resource whose type is a variable-length array of numbers, such as
[`readonly F32[]`](arrays.ts#L14) or `readonly number[]`, is an *array of numbers*: its elements are stored as the
type declares them, an `F32` in four bytes, an integer as narrow as its range, a `number` in eight, and wrapped as a
typed array of that type wraps them: [`peaks`](arrays.ts#L15), `readonly U8[] | null`, holds 300 as 44. One of
structs, such as [`readonly Hit[]`](arrays.ts#L16), `readonly Vec3[]` or `readonly boolean[]`, is an *array of
structs*: each element laid out as a struct component's value is, its members at fixed offsets. Either may be `null`.
An array of anything else, of strings, objects or structs holding an `Entity` among them, is an object.

Arrays live in shared memory, as strings do, so every thread reads them, and they take no `thread`: a declaration
giving one is rejected. A joined thread [reads them](arrays.ts#L58-L61) where the world wrote them.

A system is given an array as a *view* of its elements in place, without a copy: an array of numbers as a typed array.

- A system that only reads it sees it read-only, `readonly F32[]`, and its structs' members too.
- A system that writes it may [write its elements in place](arrays.ts#L27-L32), `values[i] = ...`, and an array of
  structs' [members](arrays.ts#L35-L38), `values[i].gain = ...`, each such write storing that member alone; either
  marks its row changed, once however many it writes. Elements in place are all it changes: its length stays as it
  is, so `push`, `pop`, `splice`, `concat` and assigning `length` are type errors, and failures of the build where
  types don't catch them. A write past the end is dropped.
- A new length is a whole new value: [`row[samples] = [...row[samples], 0]`](arrays.ts#L42) copies any array of
  its elements into storage.
- A call that makes a new array, such as `map`, `filter` or `slice`, gives an array, as the type says. An array of
  structs' element read whole, `values[i]`, and iterating one, give copies, plain objects.

A row system reading and writing elements and members compiles to a kernel, JS and WASM, as
[`halve`](arrays.ts#L27-L32) and [`soften`](arrays.ts#L35-L38) do; arrays aren't on the GPU yet. A kernel reads and
writes a number, or a struct's member, as one load or store at its element's offset, and checks an index only where
it can't prove it one of the array's: the loops over `values.length` read and write without a check, while the write
at `values.length` is checked, and dropped. It proves an index by a loop counting up to the length, `for…of`, a test
such as `if (i < values.length)`, or one check of a loop's bound before it. A read past the end is `NaN` in a
kernel, as `undefined` is in arithmetic. A body giving an array a whole new value, such as
[`extend`](arrays.ts#L41-L43), runs as written, which the build rewrites too: each struct's member it reads or writes
at an index, to that member's load or store. The lens above each system says what it compiles to, and its Compiled tab
shows the code.

A view is valid only while its system runs. The build follows each one through the body, its `const`s and the
functions of its module it's passed to; where one may be kept past the run, by a closure, a return, an outer
array or a function the build can't see, a system that only reads it [keeps a copy](arrays.ts#L53-L55), an array,
and in a system that writes it, the build fails, since what it holds is the storage itself: copy it with
`Array.from` to keep it. Outside systems, as in tables, a value is always an array, of plain objects for structs.

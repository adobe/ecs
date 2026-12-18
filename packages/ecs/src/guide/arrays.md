# Arrays of numbers

A component or resource whose type is a variable-length array of numbers, such as
[`readonly F32[]`](arrays.ts#L10) or `readonly number[]`, is an *array of numbers*: its elements are stored as the
type declares them, an `F32` in four bytes, an integer as narrow as its range, a `number` in eight, and wrapped as a
typed array of that type wraps them: [`peaks`](arrays.ts#L11), `readonly U8[] | null`, holds 300 as 44. It may be
`null`. An array of anything else, an `Entity[]` among them, is an object.

Arrays of numbers live in shared memory, as strings do, so every thread reads them, and they take no `thread`: a
declaration giving one is rejected. A joined thread [reads them](arrays.ts#L46-L48) where the world wrote them.

A system is given an array as a *view* of its elements in place, a typed array, without a copy:

- A system that only reads it sees it read-only, `readonly F32[]`.
- A system that writes it may [write its elements in place](arrays.ts#L22-L27), `values[i] = ...`, which marks its
  row changed, once however many it writes. Elements in place are all it changes: its length stays as it is, so
  `push`, `pop`, `splice`, `concat` and assigning `length` are type errors, and failures of the build where types
  don't catch them. A write past the end is dropped, as a typed array drops it.
- A new length is a whole new value: [`row[samples] = [...row[samples], 0]`](arrays.ts#L31) copies any array of
  its numbers into storage.
- A call that makes a new array, such as `map`, `filter` or `slice`, gives an array, as the type says.

A row system reading and writing elements compiles to a kernel, JS and WASM, as [`halve`](arrays.ts#L22-L27)
does; arrays of numbers aren't on the GPU yet. A kernel reads and writes elements in place, and checks an index only
where it can't prove it one of the array's: the loop over `values.length` reads and writes without a check, while the
write at `values.length` is checked, and dropped. It proves an index by a loop counting up to the length, `for…of`, a
test such as `if (i < values.length)`, or one check of a loop's bound before it. A read past the end is `NaN` in a
kernel, as `undefined` is in arithmetic. A body giving an array a whole new value, such as
[`extend`](arrays.ts#L30-L32), runs as written. The lens above each system says what it compiles to, and its Compiled
tab shows the code.

A view is valid only while its system runs. The build follows each one through the body, its `const`s and the
functions of its module it's passed to; where one may be kept past the run, by a closure, a return, an outer
array or a function the build can't see, a system that only reads it [keeps a copy](arrays.ts#L41-L43), an array,
and in a system that writes it, the build fails, since what it holds is the storage itself: copy it with
`Array.from` to keep it. Outside systems, as in tables, a value is always an array.

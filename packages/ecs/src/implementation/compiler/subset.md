# Kernel subset

What a kernel body (`kernel: true`, `"wasm"` or `"gpu"`) may contain. The build rejects anything else with a message at the
offending code. It is plain TypeScript; types are stripped before compiling.

```
body        = "(" [row ["," context ["," commands]]] ")" "=>" (block | expression) | "function" "(" ... ")" block
row         = identifier | pattern            // parameters may be destructured
statement   = declaration | (assignment | update | call) {"," (assignment | update | call)} | if | loop | break | continue
            | return | block | ";"
declaration = ("const" | "let") pattern "=" expression { "," pattern "=" expression }
pattern     = identifier | "[" item { "," item } "]" | "{" field [":" pattern] ["=" expression] { "," ... } "}"
item        = pattern ["=" expression]        // a default, for a value that is undefined; not in an assignment's
assignment  = target ("=" | "+=" | "-=" | "*=" | "/=" | "%=" | "**=" | "&=" | "|=" | "^=" | "<<=" | ">>=" | ">>>=") expression
target      = let-local | pattern of let-locals | "row[" component "]"
update      = ("++" | "--") target | target ("++" | "--")
if          = "if (" expression ")" statement ["else" statement]
loop        = "for (" [declaration | assignment] ";" [expression] ";" [assignment | update] ")" statement
            | "while (" expression ")" statement | "do" statement "while (" expression ")"
            | "for (" ("const" | "let") pattern "of" array ")" statement        // an array's elements
return      = "return"                        // ends the current row
expression  = literal | identifier | tuple | struct | unary | binary | logical | conditional | member | call
literal     = number | boolean | "null" | "undefined" | "NaN" | "Infinity"
tuple       = "[" expression { "," expression } "]"
struct      = "{" name ":" expression { "," name ":" expression } "}"
            | "{" "[" component "]" ":" expression { "," "[" component "]" ":" expression } "}"   // a command's values
unary       = ("-" | "+" | "!" | "~") expression
binary      = expression ("+" | "-" | "*" | "/" | "%" | "**" | "<" | ">" | "<=" | ">=" | "==" | "!=" | "===" | "!=="
              | "&" | "|" | "^" | "<<" | ">>" | ">>>") expression
logical     = expression ("&&" | "||" | "??") expression
conditional = expression "?" expression ":" expression
member      = expression "[" index "]" | expression "." name | expression "?." name
call        = Math-function | helper | lookup | command | reducer
```

## Values

- **Numbers and booleans** are scalars. **Tuples and structs** of them are values with a fixed shape: they are
  immutable, compiled to one local per leaf, and never allocate. A `let` takes a whole new value; its elements can't be
  assigned.
- **The body is `(row, context)`,** and either may be destructured, as in `(row, { resources, lookup, reduce })`.
- **`row[component]`** reads a component in `components.read` or `components.write`, and writes one in
  `components.write`, always whole. `row.entity` is the row's entity. A shared component is read only, as its row's
  archetype's value, which each call takes as a parameter; never optional, nor through a lookup or `up`.
- **Arrays of numbers,** `row[component]` and `context.resources[resource]` declared `readonly F32[]` and the rest,
  are read by element, `a[i]`, by `length`, and by `for…of`, and written by element, `a[i] = x`, where `components.write`
  lists the component (the build infers it): never whole, which runs the system as written. A `const` may hold one.
  **Arrays of structs**, a row's or a resource's, `readonly Vec3[]` and the like, are read and written by member,
  `a[i].x`, `a[i].position[2]`, by literal names and indexes, and written whole, `a[i] = { ... }`,
  `a[i].position = Vec3.add(a[i].position, d)`, leaf by leaf. An element or member held whole, `const p = a[i]` or a
  helper's parameter, is a local per leaf the body reads, loaded where it's held; it's copied whole leaf by leaf,
  `a[i] = a[j]`, `row[b] = a[i]`. An array is replaced whole only by a map of itself,
  `row[k] = row[k].map((element, index) => ...)`, keeping its length: a loop storing each element in place, which fails
  where the callback reads another element of the array.
  An index the compiler can't prove one of its elements is checked: a read past the end is `undefined`, which WASM and
  the GPU hold as NaN, telling it apart where the body tests it (`??` below), and a write is dropped. A kernel reading one has no optional components, and reads none through a lookup or `up`.
- **`context.resources[resource]`** reads a resource in `resources.read`, and `context.input` the system's input.
  Kernels don't write resources; they reduce into them.
- **Declarations list exactly what the body uses.** Every component in `components.read`, `components.write` and a
  lookup's `read` must be read or written as listed, every resource in `resources.read` read, and every one in
  `reduce` contributed to; a component only required belongs in `has`.
- **Indexes** are literals, field names, or constants and locals whose value is a number or string literal. Tuples and
  structs are indexed only statically, but for a local's or component's tuple of at most 16 numbers; resources and the
  input may be indexed at runtime.
- **Shapes are known at build time.** A component's, resource's or array element's value has the leaves of its declared
  type, which the build reads from the module declaring it, or from what a package's build registered. So one is used
  whole as any value is: `row[a] = row[b]`, `row[a] = up[a]`, a member in a struct literal, a command's value, a
  reduction's, or a helper's argument. What it's given to takes the leaves of its own type, so other fields are left
  out, as in JavaScript. As a test, `if (row[local])`, a tuple or struct is true wherever it's there. Where the build
  can't read a component's type, as of a key from a package external to it, its value used whole is taken as a number,
  and registering the kernel rejects a tuple or struct: destructure it. The input's fields are given on whole only to a
  component, a command or the JS kernel's helpers.
- **An optional component** of the row reads `undefined` where the entity lacks it. With `up`, WASM runs rows with it and
  without, so where the body assigns one, a test must show it's there, `if (row[local] !== undefined) row[local] = v`;
  otherwise the JS kernel runs, which fails the system for an entity lacking it. With `order`, a body with optional
  components runs as a JS kernel.
- **`a ?? b`** gives `a`, or `b` where `a` is `null` or `undefined`, evaluating `b` only there. Tuples and structs are
  chosen leaf by leaf: `row[local] ?? none` for an optional component, `lookup.name(entity)?.[component] ?? none`,
  `up?.[component] ?? none` and `values[i] ?? none` for an array's element, with `none` a constant or another such
  value of the same shape. `up?.[component]` is only read with a fallback. A local keeps whether what it holds is
  missing. The JS kernel takes any value; WASM and the GPU, which hold a missing number as NaN, tell it where the
  value is read or a local is bound to it, so a body testing one that a plain number's `let` or a branch with
  statements kept, a typed array resource's element, or an input that may lack it, has no WASM, and fails the build as
  a GPU kernel.
- **`===` of two tuples or structs** fails the build, since JavaScript compares which objects they are: compare their
  fields.

## Calls

- **`Math`:** `abs sign floor ceil round trunc min max sqrt cbrt hypot exp expm1 log log1p log2 log10 pow sin cos tan
  asin acos atan atan2 sinh cosh tanh asinh acosh atanh fround imul clz32`, and its constants.
- **Helpers:** functions and constants of any module the build resolves to a file, the kernel's own included, the
  package's math types among them. Each call is inlined in its own module's scope. A helper's body is in the same
  subset; it may `return` early inside `if`, and returns its value at its end, or nothing (`undefined`) where it only
  issues commands. A parameter may have a default, `(value, factor = 2)`, or destructure with defaults,
  `({ x, y = 0 } = origin)`: each is evaluated in the helper's own module, may read the parameters before it, and is
  taken where the argument is missing or `undefined`, not `null`. An argument may be left out only for a parameter
  with a default. No recursion, no closures, no rest parameters, no spread.
- **Lookups:** `context.lookup.name(entity)` returns the other entity's values in that lookup's `read`, or `null`.
  A component in its `write` is assigned whole, `found[component] = value`, which stamps that row changed.
- **Reductions:** `context.reduce[resource](value)` contributes a value to a resource in `reduce`; see `design.md`.
- **Commands:** `context.commands.spawn(components)({ [component]: value, ... })`, `despawn(entity)`,
  `add(entity, component, value)` or `add(entity, components, { ... })`, and `remove(entity, component)` or
  `remove(entity, components)`, with component keys bound at module scope. A list of components is an array literal of
  them, or a constant holding one (`as const`), itself or in a field of an object literal at any depth,
  `Moving.components`, in the module of the code issuing the command, the kernel's or a helper's, or imported, also
  through re-exports and namespaces, its keys read in the scope of the module that declares it. A list may spread
  others its module can read, and an object literal other objects. A component it lists that a command gives no value
  starts at its start. A list's values are a struct keyed by its components, `{ [component]: value }`, written in the
  command or held by a local or returned by a helper, each value evaluated where the struct is written; such a struct
  is only a command's value. A key the kernel's module
  doesn't import is imported by its compiled module from the module defining it, which must export it. A list the
  build can't read, such as one computed when its module runs, fails the build at the command. `add` and `remove` take a name as one key when its definition is `Symbol(...)`, as a
  list when it's a list, and otherwise fail the build with the reason; a name from a package external to the build,
  which the build can't read, is one key, and registration rejects a list there. The spawner is called where it's made.
  WASM issues `despawn`, `remove`, and an `add` that gives at most one of its components a number, which is always
  there, the others their starts, in the order the JS kernel would. A body that spawns, or gives a command anything
  else, runs as a JS kernel, as does one that only issues one command for every row.

## Kernels requiring WASM

Every kernel has a JS kernel, and one whose body WASM can run has WASM too; the notes above say what has none. With
`kernel: "wasm"` the build fails at a system without WASM, giving the reason. Where the build can't see what WASM is
generated from, as an index's layout or the type of a key from a package external to it, registering the system fails instead, in a
world that can run WASM.

## GPU kernels

Also no lookups, change filters, commands or reductions, and only 4-byte scalar values: f32, i32, u32, and booleans in
a `"storage"` layout. Loops are in. Arrays of numbers and of structs are read and written as on the CPU, their
elements of any size but 8 bytes, a boolean or narrow integer element or member included, and never given a new
length: that fails the build. A read past an array's end is NaN, 0 for a 32-bit integer element, false for a boolean.
Results follow WGSL where it leaves JS results indeterminate (NaN and infinities): a NaN read past the end compares
as WGSL compares it.

## Not in the subset

`var`, classes, closures and function expressions, `this`, `new`, `delete`, `typeof`, `in`, `instanceof`, strings
other than as keys, template literals, regular expressions, `try`, `throw`, `switch`, labels, generators, `async`,
spread, holes, optional calls, and module state other than constants.

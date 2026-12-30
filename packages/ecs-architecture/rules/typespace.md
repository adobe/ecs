---
glob: "**/*.ts"
---
- A TypeSpace is a type and a namespace of one name in `<name>/<name>.ts`: `export type Todo = ...;` and `export * as Todo from "./index.js";`, nothing else. Its `index.ts` re-exports its members, one declaration a file, named `<kind>.<name>.ts` or `<name>.ts`, not prefixed by the type's name: `add`, not `addTodo`.
- A type with operations is a TypeSpace, public or internal: an object type or interface, or a type a function of its component takes first. A type without them, an alias of a primitive or a literal union, may stay a bare `type.<name>.ts`. A TypeSpace with no members has an empty `index.ts`. `check` reports one outside a TypeSpace as `type-outside-typespace`.
- Import only `<name>.ts`, `import { Todo } from "./todo/todo.js"`, or the layer index that passes it on (`export * from "./todo/todo.js"`), and reach members as `Todo.add`; never import its `index.ts` or a member's file.
- An archetype is a TypeSpace: `export const components = [todo, label, done] as const satisfies Archetype` in `components.ts`, its type `Archetype.Row<typeof components>`; spawn with `commands.spawn(Todo.components)`.
- A system or index using only one archetype's components, and indexes in its TypeSpace, is a member of that TypeSpace, wherever it was first needed, the base's where one archetype extends another; `check` reports it as `archetype-owns`. One using only components that several archetypes hold, none the base of the rest, belongs to none of them.
- A component only the TypeSpace's members write is a member, `Todo.done`, `public: "read"` if others read or match by it, `false` if not; one others write, or several archetypes share, stays at the layer root.

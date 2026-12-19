# Hierarchies

A hierarchy is entities pointing at their parent through a reference, here `reference: "owner"`, so a child is
despawned with its parent.

A reference's type says what its target holds: `Entity<typeof Placed>` is an entity with at least `Placed`'s
components, so only a placed entity type-checks as a parent, and `up` reads them. Since the world enforces a
reference's type, a parent that stops holding them acts as if it despawned: once the shelf loses its place, the lamp on
it is despawned too. A plain `Entity` is any entity, and `Entity.none` fits every one. The same type on a component
that isn't a reference, `readonly Entity<typeof Placed>[]`, is checked only by types.

`up: { through: parent }` runs a system's rows parent first, so each row reads its parent's values as the same run
left them. The body's `up` holds what it reads of the parent, or `null` for a row without one.
[`place`](hierarchies.ts#L21-L23) adds each offset to its parent's place, so the cup, on the tray, on the table, is
at 13 after one run.

A system with `up` can't also have `order`: both decide the order of its rows.

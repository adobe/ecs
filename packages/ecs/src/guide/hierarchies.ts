// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Archetype, Entity, System, World } from "../index.js";

const parent = Symbol();
const offset = Symbol();
const placed = Symbol();
const label = Symbol();

const Placed = [offset, placed] as const satisfies Archetype;

declare module "@adobe/ecs" {
    interface Components {
        // Despawned with its parent, or when its parent isn't placed.
        [parent]: { type: Entity<typeof Placed>; reference: "owner" };
        [offset]: { type: number };
        [placed]: { type: number };
        [label]: { type: string };
    }
}

const place = System.create({ components: { with: [offset, placed] }, up: { through: parent } }, (row, { up }) => {
    row[placed] = (up === null ? 0 : up[placed]) + row[offset];
});

const where: string[] = [];
const read = System.create({ readonly: true, components: { with: [label, placed] } }, row => {
    where.push(`${row[label]} at ${row[placed]}`);
});

let shelf = Entity.none;
const spawn = System.create(({ commands }) => {
    const table = commands.spawn([label, offset, placed])({ [label]: "table", [offset]: 10, [placed]: 0 });
    const tray = commands.spawn([label, offset, placed, parent])({ [label]: "tray", [offset]: 2, [placed]: 0, [parent]: table });
    commands.spawn([label, offset, placed, parent])({ [label]: "cup", [offset]: 1, [placed]: 0, [parent]: tray });
    shelf = commands.spawn([label, offset, placed])({ [label]: "shelf", [offset]: 20, [placed]: 0 });
    commands.spawn([label, offset, placed, parent])({ [label]: "lamp", [offset]: 3, [placed]: 0, [parent]: shelf });
});

// The shelf is no longer placed, so the lamp's parent isn't what its type requires.
const unplace = System.create(({ commands }) => {
    commands.remove(shelf, [offset, placed]);
});

export const main = async (): Promise<void> => {
    await using world = World.create();
    await world.run(spawn);
    await world.run(place);
    await world.run(read);
    console.log(where.sort().join(", "));
    where.length = 0;
    await world.run(unplace);
    await world.run(read);
    console.log(where.sort().join(", "));
};

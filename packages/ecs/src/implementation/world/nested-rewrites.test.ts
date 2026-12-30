// © 2026 Adobe. MIT License. See /LICENSE for details.
import { beforeEach, describe, expect, it } from "vitest";
import { Index, System, type Entity, type F32, type U16 } from "../../index.js";
import { workers } from "../../interface/resources/workers.js";
import { createWorld } from "./create.js";

const id = Symbol();
const flag = Symbol();
const items = Symbol();
const parts = Symbol();
const copied = Symbol();
const total = Symbol();
const owner = Symbol();
const loose = Symbol();
const looseParts = Symbol();

type Part = { readonly id: U16; readonly mass: F32 };

declare module "@adobe/ecs" {
    export interface Components {
        [id]: { type: U16 };
        [flag]: { type: true };
        [items]: { type: readonly U16[] };
        [parts]: { type: readonly Part[] };
        [loose]: { type: readonly U16[] | null };
        [looseParts]: { type: readonly Part[] | null };
        [copied]: { type: U16 };
        [total]: { type: number };
        [owner]: { type: Entity };
    }
}

const byId = Index.create({ key: [id], with: [flag] });

/** Two entities of id 1, one of 3 and three of 4, and a row of arrays naming them. */
const spawn = System.create({}, ({ commands }) => {
    for (const value of [1, 1, 3, 4, 4, 4]) commands.spawn([id, flag])({ [id]: value });
    commands.spawn([items, parts])({ [items]: [4, 2, 3, 1], [parts]: [{ id: 1, mass: 2 }, { id: 4, mass: 5 }] });
});

const found: unknown[] = [];

const read = System.create({ readonly: true, components: { with: [items, parts] }, lookup: { flagged: { index: byId }, again: { index: byId } } }, (row, { lookup }) => {
    found.push(
        row[items].filter(item => lookup.flagged(item).length > 0),
        row[items].map(item => lookup.flagged(item).length),
        row[items].toSorted((a, b) => lookup.flagged(a).length - lookup.again(b).length),
        row[items].filter(item => row[items].map(other => other + lookup.flagged(item).length).includes(5)),
        lookup.flagged(row[items].filter(item => item > 1).length).length,
        lookup.flagged(lookup.again(1).length + 1).length,
        row[parts].map(part => lookup.flagged(part.id).length * part.mass),
        lookup.flagged(row[parts][1].id).length,
    );
});

const command = System.create({ components: { with: [items] }, lookup: { flagged: { index: byId } } }, (row, { commands, lookup }) => {
    row[items].map(item => { commands.spawn([copied])({ [copied]: item }); return item; });
    row[items].filter(item => {
        const tagged = lookup.flagged(item);
        if (tagged.length > 0) commands.add(tagged.at(0).entity, [total], { [total]: row[items].map(other => other * item).reduce((sum, value) => sum + value, 0) });
        return true;
    });
    commands.spawn([owner])({ [owner]: commands.spawn([total])({ [total]: lookup.flagged(4).length }) });
});

const untag = System.create({ components: { with: [items] }, lookup: { flagged: { index: byId } } }, (row, { commands, lookup }) => {
    row[items].filter(item => {
        const tagged = lookup.flagged(item);
        for (let k = 0; k < tagged.length; k++) commands.remove(tagged.at(k).entity, [flag]);
        commands.despawnWhere({ with: [copied] });
        return true;
    });
});

/** Replaces both arrays whole, the structs' from members of each element inside other calls. */
const replace = System.create({ components: { with: [items, parts] }, lookup: { flagged: { index: byId } } }, (row, { lookup }) => {
    row[parts] = row[parts].map(part => ({ id: part.id, mass: lookup.flagged(part.id).length + row[items].map(item => item * part.mass).length + part.mass }));
    row[items] = row[items].map(item => lookup.flagged(item).length);
});

/** Values in parentheses, sequences, shorthand properties and patterns, each where the build writes a call around it. */
const shapes = System.create({ readonly: true, components: { with: [items] }, lookup: { flagged: { index: byId } } }, (row, { lookup }) => {
    const all = row[items];
    const { [items]: [head, ...others] } = row;
    const { [items]: { length } } = row;
    let turns = 0;
    found.push(all.slice((1), 3), all.with(0, (turns++, 9)), { all }, head, others, length, lookup.flagged((turns++, 4)).length, turns);
});
/** Keeps a row's array by each of several uses, and by a function called after the run. */
const views: (readonly U16[] | (() => U16))[] = [];
const keepViews = System.create({ readonly: true, components: { with: [items] } }, row => {
    const all = row[items];
    const { [items]: named } = row;
    const held = row[items];
    views.push(all);
    views.push(all);
    views.push(named);
    views.push(named);
    views.push(() => held[0]);
});
/** Reads members of structs past the end, of an array a function holds, so a copy, and of one in storage. */
const readPast = System.create({ readonly: true, components: { with: [parts] } }, row => {
    const held = row[parts];
    const stored = row[parts];
    views.push(() => held[0].id);
    found.push(held[9]?.mass, held[9].mass, stored[9]?.mass, stored[9].mass, held[1].mass, stored[1].mass);
});
const overwrite = System.create({ components: { with: [items] } }, row => { row[items][0] = 99; });
/** An array's length and an element as a command's values, in a system that writes neither. */
const measure = System.create({ components: { with: [items] } }, (row, { commands }) => {
    commands.spawn([total, copied])({ [total]: row[items].length, [copied]: row[items][0] });
});
/** Lists of one call site, held together, and of ids read as each is found. */
const holdLists = System.create({ readonly: true, components: { with: [items] }, lookup: { flagged: { index: byId }, again: { index: byId } } }, (_row, { lookup }) => {
    found.push(
        lookup.flagged([1, 3, 4].map(value => lookup.again(value)).filter(list => list.length === 3).length).length,
        [1, 3, 4].map(value => lookup.again(value)).map(list => list.length),
        lookup.flagged([1, 3, 4].map(value => lookup.again(value).length).filter(length => length === 3).length).length,
    );
});
/** Fills an array that's null, whole, from a literal, a spread and `Array.from`. */
const fillNull = System.create({ components: { with: [loose, looseParts] } }, (row, _context, input: { readonly how: number }) => {
    if (input.how === 0) {
        row[loose] = [1, 2];
        row[looseParts] = [{ id: 1, mass: 2 }];
    }
    else if (input.how === 1) {
        row[loose] = [...[3], 4];
        row[looseParts] = [...[{ id: 3, mass: 4 }], { id: 5, mass: 6 }];
    }
    else {
        row[loose] = Array.from({ length: 2 }, (_, i) => i + 5);
        row[looseParts] = Array.from({ length: 1 }, (_, i) => ({ id: i, mass: 7 }));
    }
});
const spawnNull = System.create({}, ({ commands }) => { commands.spawn([loose, looseParts])({ [loose]: null, [looseParts]: null }); });
const readNull = System.create({ readonly: true, components: { with: [loose, looseParts] } }, row => { found.push(row[loose], row[looseParts]); });
const sequence = System.create({}, ({ commands }) => {
    let turns = 0;
    commands.spawn([copied])({ [copied]: (turns++, turns + 6) });
});

const copies: number[] = [];
const readCopies = System.create({ readonly: true, components: { with: [copied] } }, row => { copies.push(row[copied]); });
const totals: number[] = [];
const readTotals = System.create({ readonly: true, components: { with: [total] } }, row => { totals.push(row[total]); });
const owned: (number | undefined)[] = [];
const readOwned = System.create({ readonly: true, components: { with: [owner] }, lookup: { of: { with: [total] } } }, (row, { lookup }) => { owned.push(lookup.of(row[owner])?.[total]); });
const arrays: unknown[] = [];
const readArrays = System.create({ readonly: true, components: { with: [items, parts] } }, row => { arrays.push(row[items], row[parts]); });

describe("calls the build rewrites inside others it rewrites", () => {
    beforeEach(() => { for (const list of [found, copies, totals, owned, arrays]) list.length = 0; });

    it("read lookups in filter, map and toSorted of a row's arrays, and those in lookups", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(read);
        expect(found).toEqual([[4, 3, 1], [3, 0, 1, 2], [2, 3, 1, 4], [4, 3, 1], 1, 1, [4, 15], 3]);
    });

    it("issue commands in an array's calls, and in others' values", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(command);
        await world.run(readCopies);
        expect(copies.sort()).toEqual([1, 2, 3, 4]);
        await world.run(readTotals);
        expect(totals.sort((a, b) => a - b)).toEqual([3, 10, 30, 40]);
        await world.run(readOwned);
        expect(owned).toEqual([3]);
        await world.run(untag);
        await world.run(read);
        expect(found[1]).toEqual([0, 0, 0, 0]);
        copies.length = 0;
        await world.run(readCopies);
        expect(copies).toEqual([]);
    });

    it("keep what parentheses, sequences, shorthand properties and patterns mean", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(shapes);
        expect(found).toEqual([[2, 3], [9, 2, 3, 1], { all: [4, 2, 3, 1] }, 4, [2, 3, 1], 4, 3, 2]);
        await world.run(sequence);
        await world.run(readCopies);
        expect(copies).toEqual([7]);
    });

    it("keep copies of an array by every use that may keep it", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        views.length = 0;
        await world.run(keepViews);
        await world.run(overwrite);
        expect(views.map(view => typeof view === "function" ? view() : view)).toEqual([[4, 2, 3, 1], [4, 2, 3, 1], [4, 2, 3, 1], [4, 2, 3, 1], 4]);
    });

    it("read a struct's member past the end as undefined, of a copy as of storage", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(readPast);
        expect(found).toEqual([undefined, undefined, undefined, undefined, 5, 5]);
    });

    it("read an array's length and elements as a command's values", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(measure);
        await world.run(readCopies);
        await world.run(readTotals);
        expect([copies, totals]).toEqual([[4], [4]]);
    });

    it("give a lookup's call site one list, reused, inside another's key as anywhere", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(holdLists);
        // Each list held is the site's last, of three; what's read of each as it's found is its own.
        expect(found).toEqual([1, [3, 3, 3], 2]);
    });

    it("fill an array that's null", async () => {
        for (const [how, expected] of [[[1, 2], [{ id: 1, mass: 2 }]], [[3, 4], [{ id: 3, mass: 4 }, { id: 5, mass: 6 }]], [[5, 6], [{ id: 0, mass: 7 }]]].entries()) {
            await using world = createWorld({ [workers]: 0 });
            await world.run(spawnNull);
            await world.run(fillNull, { how });
            found.length = 0;
            await world.run(readNull);
            expect(found).toEqual(expected);
        }
    });

    it("replace arrays whole from lookups", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(replace);
        await world.run(readArrays);
        expect(arrays).toEqual([[3, 0, 1, 2], [{ id: 1, mass: 8 }, { id: 4, mass: 12 }]]);
    });
});

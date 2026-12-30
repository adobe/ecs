// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Entity } from "../../interface/entity/entity.js";
import { Index } from "../../interface/indexes/index-type.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { createWorld, type CreatedWorld } from "./create.js";
import type { U32 } from "../../interface/math/index.js";

// Changes past what a refresh patches, 4096 entities, count as an index changing only when what it holds differs.

const team = Symbol("indexUnchangedTest/team");
const label = Symbol("indexUnchangedTest/label");
const score = Symbol("indexUnchangedTest/score");
const extra = Symbol("indexUnchangedTest/extra");

declare module "@adobe/ecs" {
    interface Components {
        [team]: { type: U32 };
        [label]: { type: string };
        [score]: { type: number };
        [extra]: { type: true };
    }
}

const many = 5000;

const createIndexes = () => ({
    hashed: Index.create({ key: [team], with: [score] }),
    sorted: Index.create({ key: [team], with: [score], sorted: true }),
    keyless: Index.create({ key: [], with: [team, score] }),
    labelled: Index.create({ key: [label], with: [score] }),
});
const indexes = createIndexes();
const { hashed, sorted, keyless, labelled } = indexes;

/** What each run of a watching system saw: its index, and whether teams 1 and 2, or all it holds, changed. */
let seen: string[] = [];
const flags = (name: string, ...lists: readonly { readonly changed: boolean }[]): void => { seen.push(`${name} ${lists.map(list => list.changed ? "*" : "-").join("")}`); };
const watching = System.create({
    systems: [
        System.create({ lookup: { at: { index: hashed, changed: true } } }, ({ lookup }) => { flags("hashed", lookup.at(1), lookup.at(2)); }),
        System.create({ lookup: { at: { index: sorted, changed: true } } }, ({ lookup }) => { flags("sorted", lookup.at()); }),
        System.create({ lookup: { at: { index: keyless, changed: true } } }, ({ lookup }) => { flags("keyless", lookup.at()); }),
        System.create({ lookup: { at: { index: labelled, changed: true } } }, ({ lookup }) => { flags("labelled", lookup.at("1"), lookup.at("2")); }),
    ],
});

/** Each of the indexes' rows, as entity and score by key. */
const rowsOf = async (world: CreatedWorld, read: ReturnType<typeof createIndexes>): Promise<unknown> => {
    const found: (readonly [number, number])[][] = [];
    const add = (list: { readonly length: number; at(index: number): { readonly entity: Entity; readonly [score]: number } }): void => {
        found.push(Array.from({ length: list.length }, (_, k) => {
            const row = list.at(k);
            return [row.entity, row[score]] as const;
        }));
    };
    await world.run(System.create({
        lookup: {
            hashed: { index: read.hashed },
            sorted: { index: read.sorted },
            keyless: { index: read.keyless },
            labelled: { index: read.labelled },
        },
    }, ({ lookup }) => {
        for (const value of [0, 1, 2, 3]) add(lookup.hashed(value));
        add(lookup.sorted());
        add(lookup.keyless());
        for (const value of ["0", "1", "2", "3"]) add(lookup.labelled(value));
    }));
    return found;
};

let spawned: Entity[] = [];
/** Spawns entities of teams 1, 2 and 3 in turn. */
const spawnTeams = System.create({}, ({ commands }, { count }: { readonly count: number }) => {
    for (let k = 0; k < count; k++) spawned.push(commands.spawn([team, label, score])({ [team]: 1 + k % 3, [label]: String(1 + k % 3), [score]: k }));
});
const spawnScores = System.create({}, ({ commands }, { count }: { readonly count: number }) => {
    for (let k = 0; k < count; k++) commands.spawn([score])({ [score]: k });
});
const despawnScores = System.create({ components: { with: [score], not: [team] } }, (row, { commands }) => { commands.despawn(row.entity); });
const despawnTeams = System.create({ components: { with: [team] } }, (row, { commands }) => { commands.despawn(row.entity); });
const addExtra = System.create({ components: { with: [team], not: [extra] } }, (row, { commands }) => { commands.add(row.entity, extra); });
const rewriteKeys = System.create({ components: { with: [team, label] } }, row => {
    row[team] = row[team];
    row[label] = row[label];
});
const setTeam = System.create({}, ({ commands }, input: { readonly entity: Entity; readonly team: number }) => {
    commands.add(input.entity, team, input.team);
    commands.add(input.entity, label, String(input.team));
});

/** A world of `count` entities in every index, each watched once. */
const watched = async (count: number): Promise<CreatedWorld> => {
    const world = createWorld({ [workers]: 0 });
    spawned = [];
    await world.run(spawnTeams, { count });
    seen = [];
    await world.run(watching);
    expect(seen).toHaveLength(4);
    seen = [];
    return world;
};

/** What the watching systems see now, and that each index holds what one built from scratch does. */
const seenNow = async (world: CreatedWorld): Promise<readonly string[]> => {
    seen = [];
    await world.run(watching);
    const found = seen;
    expect(await rowsOf(world, indexes)).toEqual(await rowsOf(world, createIndexes()));
    return found;
};
const everything = ["hashed **", "sorted *", "keyless *", "labelled **"];

describe("an index after more changes than a refresh patches", () => {
    it("doesn't change when entities it doesn't hold spawn and despawn", async () => {
        await using world = await watched(10);
        await world.run(spawnScores, { count: many });
        expect(await seenNow(world)).toEqual([]);
        await world.run(despawnScores);
        expect(await seenNow(world)).toEqual([]);
    });

    it("reports only the lists an entity entered beside many it doesn't hold", async () => {
        await using world = await watched(1000);
        await world.run(spawnScores, { count: many });
        await world.run(setTeam, { entity: spawned[1], team: 3 });
        expect(await seenNow(world)).toEqual(["hashed -*", "sorted *", "labelled -*"]);
        await world.run(spawnScores, { count: 20 * many });
        await world.run(spawnTeams, { count: 1 });
        expect(await seenNow(world)).toEqual(["hashed *-", "sorted *", "keyless *", "labelled *-"]);
    });

    it("doesn't change when its entities move to another archetype, their rows found there", async () => {
        await using world = await watched(many);
        await world.run(addExtra);
        expect(await seenNow(world)).toEqual([]);
    });

    it("doesn't change when its keys are written the same, and reports only the lists of one that differs", async () => {
        await using world = await watched(many);
        await world.run(rewriteKeys);
        expect(await seenNow(world)).toEqual([]);
        await world.run(rewriteKeys);
        await world.run(setTeam, { entity: spawned[1], team: 3 });
        expect(await seenNow(world)).toEqual(["hashed -*", "sorted *", "labelled -*"]);
    });

    it("doesn't change when the journal dropped entries it hadn't read, none its own", async () => {
        await using world = await watched(10);
        for (let round = 0; round < 6; round++) {
            await world.run(spawnScores, { count: many });
            await world.run(despawnScores);
        }
        expect(await seenNow(world)).toEqual([]);
    });

    it("changes when as many of its entities as it held are others", async () => {
        await using world = await watched(many);
        await world.run(despawnTeams);
        await world.run(spawnTeams, { count: many });
        expect(await seenNow(world)).toEqual(everything);
    });

    it("keeps long unsorted buckets right, and entities that left or entered beside many that only moved", async () => {
        await using world = await watched(many);
        for (const entity of [900, 30, 2400, 1500]) await world.run(setTeam, { entity: spawned[entity], team: 2 });
        // Refreshed without reading a row, so the buckets stay unsorted.
        await world.run(watching);
        await world.run(addExtra);
        await world.run(System.create(({ commands }) => { for (const entity of spawned.slice(600, 640)) commands.despawn(entity); }));
        await world.run(spawnTeams, { count: 30 });
        expect(await seenNow(world)).toEqual(everything);
    });
});

describe("an index whose entity is despawned and its entity index another's", () => {
    it.each([[1], [many]])("changes though the new one has the same key, %i of them", async count => {
        await using world = await watched(count);
        const before = [...spawned];
        await world.run(despawnTeams);
        spawned = [];
        await world.run(spawnTeams, { count });
        expect(new Set(spawned.map(entity => entity >>> 0))).toEqual(new Set(before.map(entity => entity >>> 0)));
        expect(await seenNow(world)).toEqual(count === 1 ? ["hashed *-", "sorted *", "keyless *", "labelled *-"] : everything);
    });
});

describe("an index keyed by strings", () => {
    it("reports a list changed that emptied, its string since forgotten and back under another key's old id", async () => {
        await using world = createWorld({ [workers]: 0 });
        const byBoth = Index.create({ key: [team, label] });
        const found: string[] = [];
        const reading = System.create({ lookup: { at: { index: byBoth } } }, ({ lookup }) => {
            const list = lookup.at(1, "c");
            found.push(`${list.length}${list.changed ? "*" : ""}`);
        });
        // Another user of the index, so it's refreshed between the runs of the one reading.
        const refreshing = System.create({ lookup: { at: { index: byBoth } } }, ({ lookup }) => { lookup.at(1, "c"); });
        const held = new Map<string, Entity>();
        const spawnOne = System.create({}, ({ commands }, input: { readonly team: number; readonly label: string }) => {
            held.set(input.label, commands.spawn([team, label])({ [team]: input.team, [label]: input.label }));
        });
        const despawnOne = System.create({}, ({ commands }, input: { readonly label: string }) => {
            const entity = held.get(input.label);
            if (entity !== undefined) commands.despawn(entity);
        });
        await world.run(spawnOne, { team: 1, label: "x" });
        await world.run(refreshing);
        await world.run(spawnOne, { team: 1, label: "c" });
        await world.run(refreshing);
        await world.run(despawnOne, { label: "x" });
        await world.run(reading);
        await world.run(reading);
        await world.run(despawnOne, { label: "c" });
        await world.run(refreshing);
        // Takes the id "c" had, so "c" comes back under the one "x" had.
        await world.run(spawnOne, { team: 3, label: "y" });
        await world.run(refreshing);
        await world.run(spawnOne, { team: 2, label: "c" });
        await world.run(reading);
        await world.run(reading);
        expect(found).toEqual(["1*", "1", "0*", "0"]);
    });

    it.each([[0], [many]])("reports a key's list changed once its last entity left it, %i others moving", async moving => {
        await using world = await watched(1);
        const found: string[] = [];
        const watchLabels = System.create({ lookup: { at: { index: labelled } } }, ({ lookup }) => {
            found.push(["c", "d", "e"].map(value => `${lookup.at(value).length}${lookup.at(value).changed ? "*" : ""}`).join(" "));
        });
        await world.run(spawnTeams, { count: moving });
        const [only] = spawned;
        const relabel = System.create({}, ({ commands }, input: { readonly label: string }) => { commands.add(only, label, input.label); });
        await world.run(relabel, { label: "c" });
        world.add(watchLabels);
        await world.run(watchLabels);
        await world.run(watchLabels);
        await world.run(addExtra);
        await world.run(relabel, { label: "d" });
        await world.run(watchLabels);
        await world.run(watchLabels);
        await world.run(System.create(({ commands }) => { commands.despawn(only); }));
        await world.run(watchLabels);
        expect(found.map(each => each.split(" ").slice(0, 2).join(" "))).toEqual(["1* 0*", "1 0", "0* 1*", "0 1", "0* 0*"]);
    });
});

describe("a component watched through an index", () => {
    it("reads as changed after a system writes it later in the run that read it", async () => {
        await using world = await watched(3);
        const found: boolean[] = [];
        const watchScores = System.create({ lookup: { at: { index: hashed, changed: [score] } } }, ({ lookup }) => { found.push(lookup.at(1).changed); });
        const writeScores = System.create({ after: [watchScores], components: { with: [score] } }, row => { row[score] = row[score] + 1; });
        const both = System.create({ systems: [watchScores, writeScores] });
        world.add(watchScores);
        await world.run(watchScores);
        await world.run(watchScores);
        await world.run(both);
        await world.run(watchScores);
        await world.run(watchScores);
        expect(found).toEqual([true, false, false, true, false]);
    });

    it("doesn't read as changed when an entity that entered with it, seen since, has company written", async () => {
        await using world = await watched(3);
        const found: boolean[][] = [];
        const watchScores = System.create({
            lookup: { at: { index: hashed, changed: [score] }, all: { index: keyless, changed: [score] } },
        }, ({ lookup }) => {
            found.push([...[1, 2].map(value => lookup.at(value).changed), lookup.all().changed]);
        });
        world.add(watchScores);
        await world.run(watchScores);
        await world.run(spawnTeams, { count: 1 });
        await world.run(watchScores);
        // Values given by a command, none of them the watched component.
        await world.run(addExtra);
        await world.run(watchScores);
        expect(found.slice(1)).toEqual([[true, false, true], [false, false, false]]);
    });

    it("reads as changed after a refresh comparing the index's entries only where a row's changed", async () => {
        await using world = await watched(many);
        const found: boolean[][] = [];
        const watchScores = System.create({ lookup: { at: { index: hashed, changed: [score] } } }, ({ lookup }) => {
            found.push([1, 2, 3].map(value => lookup.at(value).changed));
        });
        const setScore = System.create({ target: "entity", components: { with: [score] } }, (row, _context, _input: { readonly entity: Entity }) => { row[score] = -1; });
        world.add(watchScores);
        await world.run(watchScores);
        await world.run(rewriteKeys);
        await world.run(setScore, { entity: spawned[1] });
        await world.run(watchScores);
        await world.run(rewriteKeys);
        await world.run(watchScores);
        expect(found).toEqual([[true, true, true], [false, true, false], [false, false, false]]);
    });
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Archetype } from "../../interface/archetype/archetype.js";
import type { Component } from "../../interface/component/component.js";
import { Entity } from "../../interface/entity/entity.js";
import { declarationOf } from "../../interface/registry/names.js";
import { System } from "../../interface/system/system.js";
import { workers } from "../../interface/resources/workers.js";
import { createWorld } from "./create.js";
import { read } from "./reads.test-helper.js";

const transform = Symbol("referenceTargetsTest/transform");
const health = Symbol("referenceTargetsTest/health");
const label = Symbol("referenceTargetsTest/label");
const parent = Symbol("referenceTargetsTest/parent");
const target = Symbol("referenceTargetsTest/target");
const anything = Symbol("referenceTargetsTest/anything");
const follower = Symbol("referenceTargetsTest/follower");

const Node = [transform, health] as const satisfies Archetype;

declare module "@adobe/ecs" {
    export interface Components {
        [transform]: { type: number };
        [health]: { type: number };
        [label]: { type: number };
        [parent]: { type: Entity<typeof Node>; reference: "owner" };
        [target]: { type: Entity<[typeof health]>; reference: "weak" };
        [anything]: { type: Entity; reference: "weak" };
        [follower]: { type: Entity<[typeof target]>; reference: "weak" };
    }
}

const edit = System.create({}, ({ commands }, input: { readonly step: number }) => {
    for (const step of steps[input.step] ?? []) step(commands);
});
let steps: ((commands: System.Commands) => void)[][] = [];
const at = (world: ReturnType<typeof createWorld>) => async (...run: ((commands: System.Commands) => void)[]) => {
    steps = [...steps, run];
    await world.run(edit, { step: steps.length - 1 });
};

const all: readonly Component.Key[] = [transform, health, label, parent, target, anything, follower];
const components = async (world: ReturnType<typeof createWorld>, entity: Entity) => {
    const values = await Promise.all(all.map(key => read(world, entity, key)));
    return all.filter((_, i) => values[i] !== null);
};

describe("reference targets", () => {
    it("record what a reference's Entity<C> requires in its declaration, and nothing for a plain Entity", () => {
        expect(declarationOf(parent)?.requires).toEqual([transform, health]);
        expect(declarationOf(target)?.requires).toEqual([health]);
        expect(declarationOf(anything)?.requires).toBeUndefined();
    });

    it("treat a reference written to a target lacking what it requires as dangling", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let node = Entity.none, bare = Entity.none, owned = Entity.none, watcher = Entity.none, loose = Entity.none;
        await step(commands => {
            node = commands.spawn(Node)({ [transform]: 1, [health]: 1 });
            bare = commands.spawn([label])({ [label]: 1 });
        });
        await step(commands => {
            owned = commands.spawn([label, parent])({ [label]: 2, [parent]: node });
            watcher = commands.spawn([label, target])({ [label]: 3, [target]: node });
            loose = commands.spawn([label, anything])({ [label]: 4, [anything]: bare });
        });
        expect(await components(world, owned)).toEqual([label, parent]);
        expect(await components(world, watcher)).toEqual([label, target]);
        expect(await components(world, loose)).toEqual([label, anything]);
        // A target without what the reference requires: an owner reference despawns its holder, a weak one is removed.
        await step(commands => {
            commands.add(watcher, target, bare);
            commands.add(owned, parent, bare);
        });
        expect(await components(world, owned)).toEqual([]);
        expect(await components(world, watcher)).toEqual([label]);
        // A spawn naming one in the same sync point, and none, which names no entity.
        let spawned = Entity.none, none = Entity.none;
        await step(commands => {
            spawned = commands.spawn([label, parent])({ [label]: 5, [parent]: bare });
            none = commands.spawn([label, target])({ [label]: 6, [target]: Entity.none });
        });
        expect(await components(world, spawned)).toEqual([]);
        expect(await components(world, none)).toEqual([label, target]);
        await world.dispose();
    });

    it("acts on every holder when a target loses a required component, and counts what it gains in the same sync point", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let node = Entity.none, child = Entity.none, grandchild = Entity.none, watcher = Entity.none;
        await step(commands => {
            node = commands.spawn(Node)({ [transform]: 1, [health]: 1 });
        });
        await step(commands => {
            child = commands.spawn([transform, health, parent])({ [transform]: 2, [health]: 2, [parent]: node });
            watcher = commands.spawn([label, target])({ [label]: 3, [target]: node });
        });
        await step(commands => {
            grandchild = commands.spawn([transform, health, parent])({ [transform]: 4, [health]: 4, [parent]: child });
        });
        // Removing transform keeps health, which `target` alone requires; `parent` requires both.
        await step(commands => commands.remove(node, transform));
        expect(await components(world, node)).toEqual([health]);
        expect(await components(world, child)).toEqual([]);
        expect(await components(world, grandchild)).toEqual([]);
        expect(await components(world, watcher)).toEqual([label, target]);
        await step(commands => commands.remove(node, health));
        expect(await components(world, watcher)).toEqual([label]);
        // A target gaining what's required in the sync point a reference to it is written keeps it.
        let gains = Entity.none, holder = Entity.none;
        await step(commands => { gains = commands.spawn([label])({ [label]: 7 }); });
        await step(commands => {
            commands.add(gains, health, 1);
            holder = commands.spawn([label, target])({ [label]: 8, [target]: gains });
        });
        expect(await components(world, holder)).toEqual([label, target]);
        await world.dispose();
    });

    it("follows a weak removal that takes what another reference requires", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let goal = Entity.none, watcher = Entity.none, follows = Entity.none;
        await step(commands => {
            goal = commands.spawn([health])({ [health]: 1 });
        });
        await step(commands => {
            watcher = commands.spawn([label, target])({ [label]: 1, [target]: goal });
        });
        await step(commands => {
            follows = commands.spawn([label, follower])({ [label]: 2, [follower]: watcher });
        });
        expect(await components(world, follows)).toEqual([label, follower]);
        await step(commands => commands.remove(goal, health));
        expect(await components(world, watcher)).toEqual([label]);
        expect(await components(world, follows)).toEqual([label]);
        await world.dispose();
    });
});

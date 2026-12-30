// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import { decodeRuns } from "./function.decode-runs.js";
import type { Plan } from "./plan/plan.js";

/**
 * Spawns what a plan loads, through `world`: its materials, merged by name into those the document has, keeping the
 * properties of one it has, and taking the one it has for one whose name differs only in case, which is an error; then
 * its models, their voxels, each painted where the plan paints its faces, and their
 * instances. Returns each model's entity by key, each material's by name, and the errors. A plan it can't read throws
 * before anything is spawned.
 */
export const applyPlan = (plan: Plan, world: {
    readonly materials: readonly { readonly name: string; readonly entity: Entity }[];
    readonly spawnMaterial: (material: Plan["materials"][number]) => Entity;
    readonly spawnModel: (model: Plan["models"][number]) => Entity;
    readonly unlockSize: (model: Entity) => void;
    readonly spawnVoxel: (model: Entity, cell: readonly [number, number, number], material: Entity, paint: Entity, paintedFaces: number) => void;
    readonly spawnInstance: (holder: Entity, of: Entity, position: readonly [number, number, number], rotation: readonly [number, number, number, number]) => void;
}): { readonly entities: ReadonlyMap<string, Entity>; readonly materials: ReadonlyMap<string, Entity>; readonly errors: readonly string[] } => {
    const contents = plan.models.map(contentsOf);
    const errors = [...plan.errors];
    const byName = new Map(world.materials.map(each => [each.name, each.entity]));
    const byFolded = new Map(world.materials.map(each => [each.name.toLowerCase(), each.name]));
    const materials = plan.materials.map(material => ({ material, fold: material.name.toLowerCase() }));
    for (const { material, fold } of materials) {
        if (byName.has(material.name)) continue;
        const folded = byFolded.get(fold);
        if (folded !== undefined) {
            errors.push(`Material "${material.name}" differs from "${folded}" only in case; using "${folded}".`);
            byName.set(material.name, byName.get(folded) ?? world.spawnMaterial(material));
            continue;
        }
        byName.set(material.name, world.spawnMaterial(material));
        byFolded.set(fold, material.name);
    }
    const entities = new Map(plan.models.map(each => [each.key, world.spawnModel(each)]));
    for (const each of plan.models) {
        const spawned = entities.get(each.key);
        if (each.unlocked && spawned !== undefined) world.unlockSize(spawned);
    }
    for (const [i, each] of plan.models.entries()) {
        const holder = entities.get(each.key);
        if (holder === undefined) continue;
        for (const { cell, name, coat, sides } of contents[i] ?? []) {
            const filling = byName.get(name);
            const covering = coat === null ? undefined : byName.get(coat);
            if (filling !== undefined) world.spawnVoxel(holder, cell, filling, covering ?? filling, covering === undefined ? 0 : sides);
        }
        for (const placed of each.instances) {
            const of = entities.get(placed.model);
            if (of !== undefined) world.spawnInstance(holder, of, placed.position, placed.rotation);
        }
    }
    return { entities, materials: byName, errors };
};

/** A model's filled cells: each one's material, and its paint, by name, and the sides that covers. */
const contentsOf = (model: Plan["models"][number]) => {
    const painted = new Map<string, { readonly coat: string; readonly sides: number }>();
    if (model.paints !== null) decodeRuns(model.size, model.paints, (x, y, z, entry) => {
        // An entry is the painted faces' bits, a space, then the paint's name.
        const [, bits = "63", name = entry] = /^(\d+) (.*)$/.exec(entry) ?? [];
        painted.set(`${x},${y},${z}`, { coat: name, sides: Number(bits) & 63 });
    });
    const filled: { readonly cell: readonly [number, number, number]; readonly name: string; readonly coat: string | null; readonly sides: number }[] = [];
    decodeRuns(model.size, model.voxels, (x, y, z, name) => {
        const over = painted.get(`${x},${y},${z}`);
        filled.push({ cell: [x, y, z], name, coat: over?.coat ?? null, sides: over?.sides ?? 0 });
    });
    return filled;
};

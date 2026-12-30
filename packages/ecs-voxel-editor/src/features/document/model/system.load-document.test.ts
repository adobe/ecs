// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { paintModel } from "../../edit/model/index.js";
import { recordHistory } from "../../history/model/plugin/system.record-history.js";
import { undo } from "../../history/model/index.js";
import { copyMaterial, isPaint, Material, name, renameMaterial, seedMaterials, selectedMaterial, selectedPaint, updateMaterial } from "../../materials/model/index.js";
import { mainModel, newDocument } from "../../voxels/model/index.js";
import { addReference, loadDocument, serializeDocument } from "./index.js";

type Look = { readonly name: string; readonly baseColor: readonly number[]; readonly paint?: true };

/** A file of one voxel of its first material, with every one of its materials. */
const fileOf = (...materials: readonly Look[]): string => JSON.stringify({
    format: "adobe-voxel", version: 1, main: "main",
    materials: materials.map(each => ({ metallic: 0, roughness: 0.5, ...each })),
    models: { main: { size: [1, 1, 1], scale: [1, 1, 1], voxels: { palette: [materials[0]?.name], runs: [1, 1] }, instances: [], selections: {} } },
});

const red = fileOf({ name: "armor", baseColor: [1, 0, 0, 1] });
const green = fileOf({ name: "armor", baseColor: [0, 1, 0, 1] });

const started = async (): Promise<World> => {
    const world = World.create({ [workers]: 0 });
    await world.run(newDocument, { size: [2, 2, 2], scale: [1, 1, 1] });
    await world.run(seedMaterials);
    return world;
};

const open = (world: World, text: string): Promise<readonly string[]> => world.run(loadDocument, { path: "opened.voxel.json", files: [["opened.voxel.json", text]] });

const save = async (world: World): Promise<string> => {
    const [saved] = await world.run(serializeDocument, { path: "opened.voxel.json", standalone: false, thumbnails: [] });
    return saved?.text ?? "";
};

const materialsIn = (text: string): readonly Look[] => JSON.parse(text).materials;

const colorOf = (text: string, wanted: string): readonly number[] | undefined => materialsIn(text).find(each => each.name === wanted)?.baseColor;

const materialNamed = System.create({ lookup: { named: { index: Material.named } } }, ({ lookup }, input: { readonly name: string }) => lookup.named(input.name)?.entity ?? null);

const entityOf = async (world: World, wanted: string): Promise<Entity> => {
    const found = await world.run(materialNamed, { name: wanted });
    if (found === null) throw new Error(`No material ${wanted}.`);
    return found;
};

const select = System.create({}, ({ resources }, input: { readonly material: Entity; readonly paint: Entity }) => {
    resources[selectedMaterial] = input.material;
    resources[selectedPaint] = input.paint;
});

const readSelected = System.create({ readonly: true, lookup: { materials: { with: [name], optional: [isPaint] } } }, ({ lookup, resources }) => ({
    material: lookup.materials(resources[selectedMaterial])?.[name] ?? null,
    paint: lookup.materials(resources[selectedPaint])?.[name] ?? null,
}));

const pickMainModel = System.create({}, ({ resources }) => {
    resources[paintModel] = resources[mainModel];
});

const readPaintModel = System.create({ readonly: true }, ({ resources }) => resources[paintModel]);

describe("opening a document while another is open", () => {
    it("gives it its own materials, not those of the one before", async () => {
        await using world = await started();
        expect(await open(world, red)).toEqual([]);
        expect(await open(world, green)).toEqual([]);
        expect(colorOf(await save(world), "armor")).toEqual([0, 1, 0, 1]);
        expect(await open(world, fileOf({ name: "cloth", baseColor: [0, 0, 1, 1] }))).toEqual([]);
        expect(colorOf(await save(world), "armor")).toBeUndefined();
    });

    it("saves as it would opened first, standard materials the one before changed or renamed included", async () => {
        await using first = await started();
        await open(first, green);
        const alone = await save(first);
        await using world = await started();
        await open(world, red);
        await world.run(updateMaterial, { entity: await entityOf(world, "wood"), baseColor: [1, 0, 1, 1], metallic: 1, roughness: 0 });
        await world.run(renameMaterial, { entity: await entityOf(world, "stone"), name: "granite" });
        await world.run(copyMaterial, { entity: await entityOf(world, "white") });
        await open(world, green);
        expect(await save(world)).toBe(alone);
    });

    it("keeps its own look for a standard material, and its own case for one's name", async () => {
        await using world = await started();
        expect(await open(world, fileOf({ name: "Stone", baseColor: [1, 0, 0, 1] }, { name: "wood", baseColor: [0, 1, 0, 1] }))).toEqual([]);
        const saved = await save(world);
        expect(colorOf(saved, "Stone")).toEqual([1, 0, 0, 1]);
        expect(colorOf(saved, "stone")).toBeUndefined();
        expect(colorOf(saved, "wood")).toEqual([0, 1, 0, 1]);
    });

    it("keeps the material and paint selected by name, or else selects its first", async () => {
        await using world = await started();
        await open(world, red);
        await world.run(select, { material: await entityOf(world, "wood"), paint: await entityOf(world, "teal") });
        await open(world, green);
        expect(await world.run(readSelected)).toEqual({ material: "wood", paint: "teal" });
        await world.run(select, { material: await entityOf(world, "armor"), paint: await entityOf(world, "teal") });
        await open(world, fileOf({ name: "cloth", baseColor: [0, 0, 1, 1] }, { name: "teal", baseColor: [0, 0, 1, 1] }));
        expect(await world.run(readSelected)).toEqual({ material: "cloth", paint: "white" });
    });

    it("saves its materials in its file's order, whichever its voxels use first", async () => {
        await using world = await started();
        const file = JSON.parse(fileOf({ name: "cloth", baseColor: [0, 0, 1, 1] }, { name: "armor", baseColor: [1, 0, 0, 1] }));
        file.models.main.voxels.palette = ["armor"];
        await open(world, JSON.stringify(file));
        const saved = await save(world);
        expect(materialsIn(saved).slice(0, 2).map(each => each.name)).toEqual(["cloth", "armor"]);
        await open(world, saved);
        expect(await save(world)).toBe(saved);
    });

    it("picks no model of the one before to place", async () => {
        await using world = await started();
        await world.run(pickMainModel);
        await open(world, green);
        expect(await world.run(readPaintModel)).toBe(Entity.none);
    });

    it("leaves nothing of the one before to undo to", async () => {
        await using world = await started();
        await open(world, red);
        await world.run(recordHistory);
        await open(world, green);
        await world.run(recordHistory);
        const opened = await save(world);
        await world.run(undo);
        expect(await save(world)).toBe(opened);
    });

    it("leaves the one before as it was when the file can't be read", async () => {
        await using world = await started();
        await open(world, red);
        const before = await save(world);
        expect(await open(world, "{")).not.toEqual([]);
        expect(await save(world)).toBe(before);
        const cut = JSON.parse(green);
        delete cut.models.main.voxels;
        await expect(open(world, JSON.stringify(cut))).rejects.toThrow();
        expect(await save(world)).toBe(before);
    });
});

it("referencing a file keeps the open document's look for a material both have", async () => {
    await using world = await started();
    await open(world, red);
    expect((await world.run(addReference, { path: "part.voxel.json", files: [["part.voxel.json", green]] })).errors).toEqual([]);
    expect(colorOf(await save(world), "armor")).toEqual([1, 0, 0, 1]);
});

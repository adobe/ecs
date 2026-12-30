// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { document, loadDocument, serializeDocument } from "../../document/model/index.js";
import { paintModel } from "../../edit/model/index.js";
import { name, seedMaterials, selectedMaterial, selectedPaint } from "../../materials/model/index.js";
import { mainModel, newDocument } from "../../voxels/model/index.js";
import { createLibraryAccess } from "./index.js";

const opened = JSON.stringify({
    format: "adobe-voxel", version: 1, main: "tower",
    materials: [
        { name: "armor", baseColor: [1, 0, 0, 1], metallic: 0, roughness: 0.5 },
        { name: "stone", baseColor: [1, 0, 0, 1], metallic: 0, roughness: 0.5 },
        { name: "neon", baseColor: [0, 1, 0, 1], metallic: 0, roughness: 0.5, paint: true },
    ],
    models: { tower: { size: [1, 1, 1], scale: [1, 1, 1], voxels: { palette: ["armor"], runs: [1, 1] }, instances: [], selections: { front: [[0, 0, 0, 4]] } } },
});

const pickMainModel = System.create({}, ({ resources }) => {
    resources[paintModel] = resources[mainModel];
});

const read = System.create({ readonly: true, lookup: { materials: { with: [name] } } }, ({ lookup, resources }) => ({
    path: resources[document].path,
    material: lookup.materials(resources[selectedMaterial])?.[name] ?? null,
    paint: lookup.materials(resources[selectedPaint])?.[name] ?? null,
    placed: resources[paintModel],
}));

const save = async (world: World): Promise<string | undefined> =>
    (await world.run(serializeDocument, { path: "new.voxel.json", standalone: false, thumbnails: [] }))[0]?.text;

it("creates a new document holding nothing of the one open before it", async () => {
    await using world = World.create({ [workers]: 0 });
    await world.run(newDocument, { size: [16, 16, 16], scale: [1, 1, 1] });
    await world.run(seedMaterials);
    const first = await save(world);
    await world.run(loadDocument, { path: "tower.voxel.json", files: [["tower.voxel.json", opened]] });
    await world.run(pickMainModel);
    await createLibraryAccess(world).create();
    expect(await world.run(read)).toEqual({ path: null, material: "stone", paint: "white", placed: Entity.none });
    // A first save of an app just started, which has no saved selections yet.
    expect(JSON.parse(await save(world) ?? "")).toEqual(JSON.parse(first ?? ""));
});

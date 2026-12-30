// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, System } from "@adobe/ecs";
import { Material } from "./material/material.js";
import { baseColor } from "./component.base-color.js";
import { isPaint } from "./component.is-paint.js";
import { materialOrder } from "./component.material-order.js";
import { metallic } from "./component.metallic.js";
import { name } from "./component.name.js";
import { roughness } from "./component.roughness.js";
import { standardMaterials } from "./constant.standard-materials.js";

import { selectedMaterial } from "./resource.selected-material.js";
import { selectedPaint } from "./resource.selected-paint.js";

/**
 * Spawns each standard material and paint a world lacks, by name, so a document made before one was standard gains it,
 * and selects the first of each where none is.
 */
export const seedMaterials: System = System.create({
    lookup: { materials: { index: Material.all } },
}, ({ lookup, commands, resources }) => {
    const known = new Map<string, Entity>();
    const all = lookup.materials();
    for (let i = 0; i < all.length; i++) known.set(all.at(i)[name], all.at(i).entity);
    const spawn = commands.spawn(Material.components);
    const spawnPaint = commands.spawn([...Material.components, isPaint]);
    let firstMaterial = Entity.none;
    let firstPaint = Entity.none;
    let order = all.length;
    for (const each of standardMaterials) {
        let entity = known.get(each.name);
        if (entity === undefined) {
            const values = { [name]: each.name, [baseColor]: each.baseColor, [metallic]: each.metallic, [roughness]: each.roughness, [materialOrder]: order++ };
            entity = each.paint === true ? spawnPaint({ ...values, [isPaint]: true }) : spawn(values);
        }
        if (each.paint === true) {
            if (firstPaint === Entity.none) firstPaint = entity;
        } else if (firstMaterial === Entity.none) firstMaterial = entity;
    }
    if (resources[selectedMaterial] === Entity.none) resources[selectedMaterial] = firstMaterial;
    if (resources[selectedPaint] === Entity.none) resources[selectedPaint] = firstPaint;
});

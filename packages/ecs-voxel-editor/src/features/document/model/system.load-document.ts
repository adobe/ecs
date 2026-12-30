// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, System } from "@adobe/ecs";
import { paintModel } from "../../edit/model/index.js";
import { Material, name, selectedMaterial, selectedPaint, standardMaterials } from "../../materials/model/index.js";
import { namedSelections } from "../../selection/model/index.js";
import { editing, editingOf, mainModel, Model } from "../../voxels/model/index.js";
import { applyPlan } from "./internal/function.apply-plan.js";
import { parseFiles } from "./internal/function.parse-files.js";
import { planLoad } from "./internal/function.plan-load.js";
import { planWorld } from "./internal/function.plan-world.js";
import { document } from "./resource.document.js";

/**
 * Opens the document at `path`, from `files`, its file and those it references, by path, as texts: every model is
 * replaced by its models and those they reach, each referenced one keeping its library file as its source; every
 * material by those of its files, the first of a name kept, and each standard one they have none of the name of; and the
 * saved selections by its main model's. The material and paint selected stay so by name, or else the first of each is;
 * no model stays picked to place.
 * Returns what couldn't be read. A file with no main model, or one it fails to read, leaves the document as it was.
 */
export const loadDocument: System<{ readonly path: string; readonly files: readonly (readonly [string, string])[] }, readonly string[]> = System.create({
    lookup: { models: { index: Model.all }, materials: { index: Material.all }, material: { with: [name] } },
}, ({ lookup, resources, commands }, input: { readonly path: string; readonly files: readonly (readonly [string, string])[] }) => {
    const { files, errors: unread } = parseFiles(input.files);
    const { plan, key } = planLoad(files, { path: input.path, name: null }, input.path, new Set());
    const main = plan.models.find(each => each.key === key);
    if (key === null || main === undefined) return [...unread, ...plan.errors, `${input.path} has no main model.`];
    const own = new Set(plan.materials.map(each => each.name.toLowerCase()));
    const kept = [...plan.materials, ...standardMaterials.filter(each => !own.has(each.name))];
    const selections = new Map(Object.entries(main.selections));
    // Before anything is despawned, as it throws for a file it can't read, and commands already issued still apply.
    const { entities, materials, errors } = applyPlan({ ...plan, materials: kept }, planWorld(commands, []));
    const all = lookup.models();
    for (let i = 0; i < all.length; i++) commands.despawn(all.at(i).entity);
    const known = lookup.materials();
    for (let i = 0; i < known.length; i++) commands.despawn(known.at(i).entity);
    const selected = (before: Entity, paint: boolean): Entity => {
        const named = lookup.material(before)?.[name];
        const choices = kept.filter(each => (each.paint === true) === paint);
        const chosen = choices.find(each => each.name === named) ?? choices[0];
        return chosen === undefined ? Entity.none : materials.get(chosen.name) ?? Entity.none;
    };
    resources[selectedMaterial] = selected(resources[selectedMaterial], false);
    resources[selectedPaint] = selected(resources[selectedPaint], true);
    if (resources[paintModel] !== Entity.none) resources[paintModel] = Entity.none;
    const top = entities.get(key);
    if (top !== undefined) {
        resources[mainModel] = top;
        resources[editing] = editingOf(top, [], top);
    }
    resources[namedSelections] = selections;
    resources[document] = { path: input.path };
    return [...unread, ...errors];
});

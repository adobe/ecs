// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { node } from "../../../model/index.js";
import { folds } from "./resource.folds.js";
import { toggledFolds } from "./resource.toggled-folds.js";

/** Opens a folder, or folds it; a fold with nothing inside changes nothing. */
export const toggleFold: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { with: [node] } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const found = lookup.nodes(input.entity);
    if (found === null) return;
    const key = found[node].id;
    if (resources[folds].get(key)?.foldable !== true) return;
    const next = new Set(resources[toggledFolds]);
    if (!next.delete(key)) next.add(key);
    resources[toggledFolds] = next;
});

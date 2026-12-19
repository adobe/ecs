// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** Whether a node is a feature: the root, or a folder in a `features` folder or in a group of one, but not a group. */
export const isFeature = (byId: ReadonlyMap<string, MapNode>, root: string, id: string): boolean => {
    if (id === root) return true;
    const each = byId.get(id);
    if (each?.kind !== "folder" || each.featureGroup === true || each.parent === undefined) return false;
    const holder = byId.get(each.parent);
    return holder?.kind === "folder" && (holder.name === "features" || holder.featureGroup === true);
};

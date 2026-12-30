// © 2026 Adobe. MIT License. See /LICENSE for details.
import { buildingMaterials } from "./constant.standard-materials/constant.building-materials.js";
import { standardPaints } from "./constant.standard-materials/constant.standard-paints.js";
import type { StandardMaterial } from "./constant.standard-materials/standard-material/standard-material.js";

/** The materials, then the paints, every document has, unless it has its own of the same name. */
export const standardMaterials: readonly StandardMaterial[] = [
    ...buildingMaterials,
    ...standardPaints.map(each => ({ ...each, paint: true as const })),
];

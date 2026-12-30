// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { materialOrder } from "../component.material-order.js";
import { components } from "./components.js";

/** Every material, in the order they were added. */
export const all = Index.create({ key: [materialOrder], sorted: true, with: [...components] });

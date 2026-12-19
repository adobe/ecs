// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { PaletteItem } from "../palette-item/palette-item.js";

/** A titled section of `<palette-panel>`'s items; one with none isn't shown. */
export type PaletteSection = { readonly title: string; readonly items: readonly PaletteItem[] };

export * as PaletteSection from "./index.js";

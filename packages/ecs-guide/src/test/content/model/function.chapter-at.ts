// © 2026 Adobe. MIT License. See /LICENSE for details.
import { chapters } from "../../../features/content/model/index.js";

/** The chapter at an address: `resources` for Resources. */
export const chapterAt = (slug: string): (typeof chapters)[number] | undefined => chapters.find(chapter => chapter.slug === slug);

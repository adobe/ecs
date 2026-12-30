// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter } from "./chapter/chapter.js";
import { shown } from "./component.shown.js";

/** The chapter shown when an address names none or one that isn't a chapter. */
const firstSlug = "overview";

/** Shows the chapter at an address, or the overview for an address that names none. */
export const showChapter: System<{ readonly slug: string }> = System.create({
    kernel: false,
    components: { with: [Chapter.chapter, Chapter.slug], optional: [shown] },
    lookup: { bySlug: { index: Chapter.bySlug } },
}, (row, { lookup, commands }, input: { readonly slug: string }) => {
    const chosen = (lookup.bySlug(input.slug) ?? lookup.bySlug(firstSlug))?.entity === row.entity;
    if (chosen && row[shown] === undefined) commands.add(row.entity, shown);
    else if (!chosen && row[shown] !== undefined) commands.remove(row.entity, shown);
});

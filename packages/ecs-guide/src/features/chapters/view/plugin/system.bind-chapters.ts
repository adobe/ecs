// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter } from "../../model/index.js";
import type { GuideNav } from "../../elements/index.js";
import { nav } from "./resource.nav.js";

/** Lists the chapters in the navigation, in order, whenever a chapter is added. */
export const bindChapters: System = System.create({
    readonly: true,
    resources: { is: [nav] },
    lookup: { chapters: { index: Chapter.inOrder, changed: true } },
}, ({ resources, lookup }) => {
    const listed = lookup.chapters();
    const chapters: GuideNav["chapters"][number][] = [];
    for (let index = 0; index < listed.length; index++) {
        const item = listed.at(index);
        chapters.push({ slug: item[Chapter.slug], title: item[Chapter.title], part: item[Chapter.part] });
    }
    resources[nav].chapters = chapters;
});

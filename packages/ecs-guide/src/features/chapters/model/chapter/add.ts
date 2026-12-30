// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { components } from "./components.js";
import { chapterOrder } from "./component.chapter-order.js";
import { owner } from "./component.owner.js";
import { part } from "./component.part.js";
import { prose } from "./component.prose.js";
import { slug } from "./component.slug.js";
import { title } from "./component.title.js";

/** A chapter as the guide's content gives it, its prose rendered. */
type ChapterContent = { readonly slug: string; readonly title: string; readonly part: string; readonly package: string; readonly prose: string };

/** Adds the guide's chapters, in the guide's order. */
export const add: System<{ readonly chapters: readonly ChapterContent[] }> = System.create({}, ({ commands }, input: { readonly chapters: readonly ChapterContent[] }) => {
    for (const [order, item] of input.chapters.entries()) {
        commands.spawn(components)({ [chapterOrder]: order, [slug]: item.slug, [title]: item.title, [part]: item.part, [owner]: item.package, [prose]: item.prose });
    }
});

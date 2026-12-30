// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { chapter } from "./component.chapter.js";
import { chapterOrder } from "./component.chapter-order.js";
import { part } from "./component.part.js";
import { slug } from "./component.slug.js";
import { title } from "./component.title.js";

/** Every chapter, in the guide's order. */
export const inOrder = Index.create({ key: [chapterOrder], sorted: true, with: [chapter, slug, title, part] });

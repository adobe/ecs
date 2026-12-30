// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { chapter } from "./component.chapter.js";
import { chapterOrder } from "./component.chapter-order.js";
import { slug } from "./component.slug.js";
import { title } from "./component.title.js";
import { part } from "./component.part.js";
import { owner } from "./component.owner.js";
import { prose } from "./component.prose.js";

/** What a chapter spawns with. */
export const components = [chapter, chapterOrder, slug, title, part, owner, prose] as const satisfies Archetype;

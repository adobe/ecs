// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { chapter } from "./component.chapter.js";
import { slug } from "./component.slug.js";

/** Chapters by their address. */
export const bySlug = Index.create({ key: [slug], unique: true, with: [chapter] });

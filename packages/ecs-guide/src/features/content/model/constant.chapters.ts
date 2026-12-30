// © 2026 Adobe. MIT License. See /LICENSE for details.
import { packages } from "virtual:guide-packages";
import type { Chapter } from "./internal/chapter/chapter.js";
import { asConsumer } from "./constant.chapters/function.as-consumer.js";
import { chaptersOf } from "./constant.chapters/function.chapters-of.js";

const byName = <T extends { readonly name: string }>(files: readonly T[]): readonly T[] => [...files].sort((a, b) => a.name.localeCompare(b.name));

/**
 * The guide's chapters: each package's, in the guide's order. The first package's chapters are in
 * the parts its index gives; each other package's are in one part, titled by its name.
 */
export const chapters: readonly Chapter[] = packages.reduce<readonly Chapter[]>((before, { name, index, prose, sources, outputs }, at) => [
    ...before,
    ...chaptersOf(
        { package: name, part: at === 0 ? null : name },
        index, byName(prose), byName(sources).map(file => ({ name: file.name, source: asConsumer(file.source, name) })), byName(outputs),
    ),
], []);

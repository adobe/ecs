// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Chapter } from "../internal/chapter/chapter.js";
import type { ExampleFile } from "../internal/example-file/example-file.js";
import { linesLink } from "./function.chapters-of/function.lines-link.js";
import { slugOf } from "./function.chapters-of/function.slug-of.js";

/**
 * The guide's chapters, read from each package's files beside its programs: its index, `README.md`, which lists them in
 * order, grouped by part; each chapter's prose, `name.md`, under its title; its programs, `name.ts` and
 * `name.type-test.ts`, and what they print, `name.out`, by the prose's name. A chapter's address is its title's anchor,
 * `resources`, as GitHub makes it.
 */

/** An entry of the guide's index: `- [Resources](resources.md)`. */
const entry = /^- \[([^\]]+)\]\(([^)]+\.md)\)$/;

/** The prose's links: to lines of a program, `[text](resources.ts#L4-L9)`, or `#L4` for one, or to a chapter. */
const programLink = /\]\(([^)#\s]+\.ts)#L(\d+)(?:-L(\d+))?\)/g;

const chapterLink = /\]\(([^)#\s]+\.md)\)/g;

/** Where a package's chapters go in the guide: its name, and the part every chapter of it is in, or null to take the parts its index gives. */
type Section = { readonly package: string; readonly part: string | null };

/**
 * A package's chapters, as its index lists them: each with its prose, its files and what its programs print, given by
 * their names, placed in the guide as `section` says.
 */
export const chaptersOf = (section: Section, index: string, prose: readonly ExampleFile[], files: readonly ExampleFile[], outputs: readonly ExampleFile[] = []): readonly Chapter[] => {
    const listed: { readonly title: string; readonly part: string; readonly file: string }[] = [];
    let part = "";
    for (const line of index.split("\n")) {
        const heading = /^## (.+)$/.exec(line);
        if (heading !== null) part = heading[1] ?? "";
        const found = entry.exec(line);
        if (found === null) continue;
        listed.push({ title: found[1] ?? "", part: section.part ?? part, file: found[2] ?? "" });
    }
    const slugs = new Map(listed.map(item => [item.file, slugOf(item.title)]));
    return listed.map(({ title, part: within, file }) => {
        const slug = slugs.get(file) ?? "";
        const stem = file.slice(0, -".md".length);
        const source = prose.find(item => item.name === file)?.source ?? "";
        const body = source.replace(/^# [^\n]*\n/, "").trim()
            .replace(programLink, (_link, name: string, from: string, to: string | undefined) =>
                `](${linesLink(slug, { file: name, from: Number(from), to: Number(to ?? from) })} "${to === undefined || to === from ? `Line ${from}` : `Lines ${from}–${to}`} of ${name}, in the editor")`)
            .replace(chapterLink, (link, name: string) => slugs.has(name) ? `](#${slugs.get(name)})` : link);
        const expected = outputs.find(output => output.name === `${stem}.out`)?.source ?? "";
        return { package: section.package, slug, title, part: within, prose: body, files: files.filter(item => item.name.startsWith(`${stem}.`)), expected };
    });
};

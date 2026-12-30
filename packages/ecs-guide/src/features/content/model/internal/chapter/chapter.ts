// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ExampleFile } from "../example-file/example-file.js";

export type Chapter = {
    /** The package it's a chapter of, whose guide section it's in. */
    readonly package: string;
    /** Its address: `resources`. */
    readonly slug: string;
    readonly title: string;
    /** The part of the guide it's in: `Basics`, `Intermediate`, `Advanced` or `UI`; empty for one listed before the index's first part. */
    readonly part: string;
    /** Its prose as markdown, under its title, each link to lines of a program a link to them in the editor (`linesLink`). */
    readonly prose: string;
    readonly files: readonly ExampleFile[];
    /** What its program prints, as its `.out` file says; empty for none. */
    readonly expected: string;
};

export * as Chapter from "./index.js";

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import type { Source } from "../../../../model/index.js";
import type { QuickInfo } from "../../../checker/model/index.js";

/**
 * The guide's builds: TypeScript's checks and the ECS build's compiles of each chapter's files, off the main thread.
 * A request names the chapter, its files' revision and the package they're examples of; checks and compiles start once the files stop changing, a
 * chapter's first at once, and each result is dispatched on the page's root, as `guide-checked` and `guide-compiled`:
 * a failure of TypeScript or the compiler themselves among them, as a problem, and they're tried again on the next.
 */
export type Builds = {
    readonly request: (chapter: Entity, revision: number, files: readonly Source[], owner: string) => void;
    /**
     * What TypeScript says is at `position` in a chapter's file, with `code` its text as it is now, the chapter's other
     * files as last requested; null for nothing, or a request a newer one replaced.
     */
    readonly info: (chapter: Entity, file: string, code: string, position: number) => Promise<QuickInfo | null>;
};

export * as Builds from "./index.js";

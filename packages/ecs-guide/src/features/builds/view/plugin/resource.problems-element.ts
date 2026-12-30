// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideProblems } from "../../elements/index.js";

/** The page's list of problems; null until the page provides it. */
export const problemsElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [problemsElement]: { type: GuideProblems | null; thread: "main" };
    }
}

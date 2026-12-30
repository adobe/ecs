// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../model/index.js";

/** Whether a chapter's files are as the guide has them. */
export const unedited = (current: readonly Source[], original: readonly Source[]): boolean =>
    current.length === original.length && current.every((file, index) => file.code === original[index]?.code);

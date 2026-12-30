// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "./source/source.js";

/** Whether a worker's message holds examples' sources. */
export const isSources = (value: unknown): value is readonly Source[] => Array.isArray(value)
    && value.every(item => typeof item === "object" && item !== null && typeof Reflect.get(item, "name") === "string" && typeof Reflect.get(item, "code") === "string");

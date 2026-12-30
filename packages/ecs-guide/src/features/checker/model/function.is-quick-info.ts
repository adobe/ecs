// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Part } from "./part/part.js";
import type { QuickInfo } from "./quick-info/quick-info.js";

const isParts = (value: unknown): value is readonly Part[] => Array.isArray(value)
    && value.every(item => typeof item === "object" && item !== null && typeof Reflect.get(item, "text") === "string" && typeof Reflect.get(item, "kind") === "string");

/** Whether a value is what an info reply says of a place. */
export const isQuickInfo = (value: unknown): value is QuickInfo => {
    if (typeof value !== "object" || value === null) return false;
    const tags: unknown = Reflect.get(value, "tags");
    return typeof Reflect.get(value, "start") === "number" && typeof Reflect.get(value, "length") === "number"
        && isParts(Reflect.get(value, "display")) && isParts(Reflect.get(value, "documentation"))
        && Array.isArray(tags) && tags.every(tag => typeof tag === "object" && tag !== null && typeof Reflect.get(tag, "name") === "string" && isParts(Reflect.get(tag, "text")));
};

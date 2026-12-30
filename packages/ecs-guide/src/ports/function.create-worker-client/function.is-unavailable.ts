// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Unavailable } from "../internal/unavailable/unavailable.js";

/** Whether a worker's message says it failed to load. */
export const isUnavailable = (data: unknown): data is Unavailable =>
    typeof data === "object" && data !== null && Reflect.get(data, "kind") === "unavailable" && typeof Reflect.get(data, "reason") === "string";

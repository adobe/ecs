// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isSources } from "../../../model/index.js";
import type { CheckRequest } from "./check-request/check-request.js";

/** A check's request, from a message the page posted; null for anything else. */
export const checkRequestOf = (data: unknown): CheckRequest | null => {
    if (typeof data !== "object" || data === null || Reflect.get(data, "kind") !== "check") return null;
    const version: unknown = Reflect.get(data, "version");
    const owner: unknown = Reflect.get(data, "owner");
    const files: unknown = Reflect.get(data, "files");
    return typeof version === "number" && typeof owner === "string" && isSources(files) ? { kind: "check", version, owner, files } : null;
};

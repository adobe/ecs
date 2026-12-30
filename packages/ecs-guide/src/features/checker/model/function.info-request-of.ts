// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isSources } from "../../../model/index.js";
import type { InfoRequest } from "./info-request/info-request.js";

/** A request for what's at a place, from a message the page posted; null for anything else. */
export const infoRequestOf = (data: unknown): InfoRequest | null => {
    if (typeof data !== "object" || data === null || Reflect.get(data, "kind") !== "info") return null;
    const serial: unknown = Reflect.get(data, "serial");
    const owner: unknown = Reflect.get(data, "owner");
    const files: unknown = Reflect.get(data, "files");
    const file: unknown = Reflect.get(data, "file");
    const position: unknown = Reflect.get(data, "position");
    return typeof serial === "number" && typeof owner === "string" && isSources(files) && typeof file === "string" && typeof position === "number"
        ? { kind: "info", serial, owner, files, file, position } : null;
};

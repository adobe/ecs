// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Lines } from "./internal/lines/lines.js";

/** A lines address's chapter, file and lines; null for any other hash. */
export const linesOf = (hash: string): { readonly slug: string; readonly lines: Lines } | null => {
    const match = /^#([^/]+)\/([^/]+)\/L(\d+)-L(\d+)$/.exec(hash);
    if (match === null) return null;
    return { slug: match[1] ?? "", lines: { file: match[2] ?? "", from: Number(match[3]), to: Number(match[4]) } };
};

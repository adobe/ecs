// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Lines } from "../../internal/lines/lines.js";

/** The address of lines of a chapter's file, which shows them in its editor. */
export const linesLink = (slug: string, lines: Lines): string => `#${slug}/${lines.file}/L${lines.from}-L${lines.to}`;

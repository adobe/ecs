// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A heading's anchor, as GitHub makes it. */
export const slugOf = (heading: string): string =>
    heading.trim().toLowerCase().replace(/[^\p{Letter}\p{Number}\s-]/gu, "").replace(/\s/g, "-");

// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Text with the package's version, which ids name, left out, as the package's guide test compares it. */
export const unversioned = (text: string): string => text.replace(/@adobe\/ecs@[^/\s]+\//g, "@adobe/ecs/");

// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A guide file as a reader sees it: importing its package by name, as a consumer does, where the file, one of the
 * package's own, imports its sources' root as `../index.js`. Both resolve to the package where the guide compiles it,
 * in the package's sources, and checks it, so the file is otherwise the same, line for line.
 */
export const asConsumer = (source: string, name: string): string => source.replaceAll(` from "../index.js";`, ` from ${JSON.stringify(name)};`);

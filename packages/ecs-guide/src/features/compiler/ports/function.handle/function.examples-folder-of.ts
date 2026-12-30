// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * Where a package's examples are, as the compiler sees them: in its sources, where its guide's files are, so they
 * compile as its own tests do, and their keys' ids name it, as `identity.out` shows.
 */
export const examplesFolderOf = (name: string): string => `/node_modules/${name}/src/guide`;

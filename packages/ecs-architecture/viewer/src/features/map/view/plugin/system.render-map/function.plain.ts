// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A type as written, for reading: without `readonly`, as every value the map shows is immutable, and an entity of an
 * archetype's TypeSpace, `Entity<typeof Model.components>`, as `Entity<Model>`.
 */
export const plain = (type: string): string => type
    .replace(/\breadonly\s+/g, "")
    .replace(/\bEntity<\s*typeof\s+([A-Z][\w$]*(?:\.[A-Z][\w$]*)*)\.components\s*>/g, "Entity<$1>");

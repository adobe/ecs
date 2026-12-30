// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Whether a module is a chapter's type test, which has no `main`. */
export const checksTypesOnly = (name: string): boolean => name.endsWith(".type-test.ts");

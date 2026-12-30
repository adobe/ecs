// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/** The editor's code. */
export const codeOf = (page: Page): Promise<string> =>
    page.evaluate(() => document.querySelector("guide-editor")?.file.code ?? "");

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/** What the console shows, a line each, as a `.out` file holds it. */
export const consoleOf = (page: Page): Promise<string> =>
    page.evaluate(() => (document.querySelector("guide-console")?.logged.entries ?? []).map(entry => `${entry.text}\n`).join(""));

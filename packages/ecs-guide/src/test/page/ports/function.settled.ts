// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";
import { statusOf } from "./function.status-of.js";

/**
 * Waits for the build of an edit just made to land: the status leaves what it said, as the edit compiles, and ends;
 * an edit so quick that the status never showed it compiling waits a moment, then for the end.
 */
export const settled = async (page: Page, before: string): Promise<string> => {
    await page.waitForFunction(text => (document.querySelector("guide-status")?.shadowRoot?.querySelector("sp-status-light")?.textContent ?? "") !== text, before, { timeout: 3000 }).catch(() => undefined);
    return statusOf(page);
};

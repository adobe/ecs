// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/** Replaces the code in the editor as a reader would: selecting it all and typing in its place. */
export const replaceCode = async (page: Page, code: string): Promise<void> => {
    await page.locator("guide-editor .cm-content").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(code);
};

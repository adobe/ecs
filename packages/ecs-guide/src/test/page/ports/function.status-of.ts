// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";
import { heard } from "./internal/constant.heard.js";

/** The status line's words, once they match `pattern`: by default, once the run has ended. */
export const statusOf = async (page: Page, pattern: RegExp = /Finished|Failed|rejected|failed/): Promise<string> => {
    const handle = await page.waitForFunction(source => {
        const text = document.querySelector("guide-status")?.shadowRoot?.querySelector("sp-status-light")?.textContent ?? "";
        return new RegExp(source).test(text) ? text : null;
    }, pattern.source).catch(async (error: unknown) => {
        // What the page shows instead, for a failure: its status, what it logged and its problems.
        const shown = await page.evaluate(() => ({
            status: document.querySelector("guide-status")?.shadowRoot?.querySelector("sp-status-light")?.textContent ?? null,
            console: document.querySelector("guide-console")?.shadowRoot?.querySelector("ol")?.innerText.slice(0, 400) ?? null,
            problems: document.querySelector("guide-problems")?.shadowRoot?.querySelector("ul")?.innerText.slice(0, 400) ?? null,
        })).catch(() => null);
        const lines = heard.get(page)?.slice(-40) ?? [];
        throw new Error(`the status never matched ${String(pattern)}: ${JSON.stringify(shown)}; heard: ${JSON.stringify(lines)}`, { cause: error });
    });
    return String(await handle.jsonValue());
};

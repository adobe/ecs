// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Browser, Page } from "playwright";

/** A page of the guide at `url`, recording what it logs as errors, in the color scheme given. */
export const open = async (browser: Browser, url: string, colorScheme: "light" | "dark" = "light"): Promise<{ readonly page: Page; readonly errors: string[] }> => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
        if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(url);
    return { page, errors };
};

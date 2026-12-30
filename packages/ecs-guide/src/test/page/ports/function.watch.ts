// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";
import { heard } from "./internal/constant.heard.js";

/** Records what a page and its workers log and throw, which a status that never comes reports. */
export const watch = (page: Page): Page => {
    const lines: string[] = [];
    heard.set(page, lines);
    page.on("console", message => lines.push(`${message.type()}: ${message.text()}`));
    page.on("pageerror", error => lines.push(`pageerror: ${error.message}`));
    page.on("worker", worker => {
        lines.push(`worker: ${worker.url()}`);
        worker.on("console", message => lines.push(`worker ${message.type()}: ${message.text()}`));
        worker.on("close", () => lines.push(`worker closed: ${worker.url()}`));
    });
    return page;
};

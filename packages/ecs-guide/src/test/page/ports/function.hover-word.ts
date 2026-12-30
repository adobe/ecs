// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/**
 * Rests the pointer on `word` where it's first found in the editor's line holding `line`, scrolling the editor to the
 * line first, since it draws only the lines in view.
 */
export const hoverWord = async (page: Page, line: string, word: string): Promise<void> => {
    const point = await page.evaluate(async ([line, word]) => {
        const root = document.querySelector("guide-editor")?.shadowRoot;
        const scroller = root?.querySelector(".cm-scroller");
        if (!(scroller instanceof HTMLElement)) return null;
        /** Where the word is in a line drawn now, if one holds `line`. */
        const find = (): { readonly x: number; readonly y: number } | null => {
            for (const element of root?.querySelectorAll(".cm-line") ?? []) {
                const text = element.textContent ?? "";
                if (!text.includes(line)) continue;
                let offset = text.indexOf(line) + line.indexOf(word);
                const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
                    const length = node.textContent?.length ?? 0;
                    if (offset < length) {
                        const range = document.createRange();
                        range.setStart(node, offset);
                        range.setEnd(node, offset + 1);
                        const box = range.getBoundingClientRect();
                        const view = scroller.getBoundingClientRect();
                        if (box.top < view.top || box.bottom > view.bottom) return null;
                        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
                    }
                    offset -= length;
                }
            }
            return null;
        };
        const settle = (): Promise<unknown> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const shown = find();
        if (shown !== null) return shown;
        for (let top = 0; top <= scroller.scrollHeight; top += scroller.clientHeight / 3) {
            scroller.scrollTop = top;
            await settle();
            const found = find();
            if (found !== null) return found;
        }
        return null;
    }, [line, word]);
    if (point === null) throw new Error(`no "${word}" in a line with "${line}" in view`);
    await page.mouse.move(point.x, point.y);
};

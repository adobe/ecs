// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/**
 * The contrast of each line of text in the editor's tooltip shown, against the background behind it: WCAG's ratio of
 * their relative luminances, each color as the page resolves it.
 */
export const tooltipContrasts = (page: Page, selector = ".cm-tooltip"): Promise<readonly { readonly text: string; readonly ratio: number }[]> => page.evaluate(within => {
    const root = document.querySelector("guide-editor")?.shadowRoot;
    const tooltip = root?.querySelector(within);
    if (!(tooltip instanceof HTMLElement)) return [];
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    /** A color's red, green, blue and alpha, as a canvas paints it. */
    const rgba = (color: string): readonly number[] => {
        if (canvas === null) return [0, 0, 0, 0];
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const luminance = ([r = 0, g = 0, b = 0]: readonly number[]): number => {
        const linear = (value: number): number => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    /** The first opaque background at or above an element. */
    const background = (element: Element): readonly number[] => {
        const parentOf = (at: Element): Element | null => {
            const root = at.getRootNode();
            return at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
        };
        for (let at: Element | null = element; at !== null; at = parentOf(at)) {
            const color = rgba(getComputedStyle(at).backgroundColor);
            if ((color[3] ?? 0) > 200) return color;
        }
        return [255, 255, 255, 255];
    };
    const texts = [...tooltip.querySelectorAll("*")].filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""));
    return texts.map(element => {
        const [lighter, darker] = [luminance(rgba(getComputedStyle(element).color)), luminance(background(element))].sort((a, b) => b - a);
        return { text: (element.textContent ?? "").slice(0, 40), ratio: ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05) };
    });
}, selector);

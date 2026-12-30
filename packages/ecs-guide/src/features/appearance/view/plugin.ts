// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { appearanceElements } from "../elements/index.js";
import { setDark, setProseWidth, setStacked, setWebgpu } from "../model/index.js";
import { all, define, on, root } from "../../../view/index.js";
import { proseWidthKey } from "./plugin/constant.prose-width-key.js";
import { stackedBelow } from "./plugin/constant.stacked-below.js";
import { findAppearance } from "./plugin/system.find-appearance.js";
import { bindTheme } from "./plugin/system.bind-theme.js";
import { bindWebgpu } from "./plugin/system.bind-webgpu.js";
import { bindNote } from "./plugin/system.bind-note.js";
import { bindColumns } from "./plugin/system.bind-columns.js";

/** Keeps the prose's width for the reader; storage the browser refuses keeps nothing. */
const keep = (width: number): void => {
    try {
        localStorage.setItem(proseWidthKey, String(Math.round(width)));
    } catch {
        // A private window, or storage blocked: the width lasts the visit.
    }
};

/**
 * The page light or dark as the system prefers, its columns side by side or stacked as its width allows, the prose as
 * wide as the reader makes it, and whether this browser has WebGPU, asked once, where it matters.
 */
export const plugin: Plugin<typeof root> = {
    systems: [findAppearance, bindTheme, bindWebgpu, bindNote, bindColumns],
    connect: (world, { [root]: page }) => {
        define(appearanceElements);
        const narrow = matchMedia(`(max-width: ${stackedBelow}px)`);
        const stack = (): void => void world.run(setStacked, { stacked: narrow.matches });
        narrow.addEventListener("change", stack);
        const resized = (event: Event): void => {
            const target = event.target;
            if (!(target instanceof HTMLElement) || !target.classList.contains("columns")) return;
            const width = Number(Reflect.get(target, "splitterPos"));
            if (!Number.isFinite(width)) return;
            keep(width);
            void world.run(setProseWidth, { width });
        };
        const scheme = matchMedia("(prefers-color-scheme: dark)");
        const follow = (): void => void world.run(setDark, { dark: scheme.matches });
        scheme.addEventListener("change", follow);
        // Its types declare it, but a browser without WebGPU has none.
        const gpu: GPU | undefined = navigator.gpu;
        const adapter = gpu === undefined ? Promise.resolve(null) : gpu.requestAdapter().catch(() => null);
        void adapter.then(found => world.run(setWebgpu, { webgpu: found === null ? "unavailable" : "available" }));
        return all(() => scheme.removeEventListener("change", follow), () => narrow.removeEventListener("change", stack), on(page, "change", resized));
    },
};

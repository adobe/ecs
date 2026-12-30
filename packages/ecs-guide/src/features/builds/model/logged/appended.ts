// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "../../../runs/model/index.js";
import { keptLines } from "./appended/constant.kept-lines.js";
import type { Logged } from "./logged.js";

/** `logged` with `entries` after it, keeping the latest `keptLines`. */
export const appended = (current: Logged, entries: readonly Entry[]): Logged => {
    const all = [...current.entries, ...entries];
    const excess = Math.max(all.length - keptLines, 0);
    return { entries: excess === 0 ? all : all.slice(excess), dropped: current.dropped + excess };
};

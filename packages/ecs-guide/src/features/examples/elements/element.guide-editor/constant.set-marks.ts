// © 2026 Adobe. MIT License. See /LICENSE for details.
import { StateEffect } from "@codemirror/state";
import type { MarkedSystem } from "./marked-system/marked-system.js";

/** Marks the systems, and whether they're from a build before the latest edit. */
export const setMarks = StateEffect.define<{ readonly systems: readonly MarkedSystem[]; readonly stale: boolean }>();

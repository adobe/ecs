// © 2026 Adobe. MIT License. See /LICENSE for details.
import { createGuard } from "./constant.guards/function.create-guard.js";

/**
 * The checks loop protection puts in a run's compiled code (`protect`). Each counts its calls, and every so
 * often reads the time: the first read in a task marks when it started, and a task that runs past `budget` throws, so a
 * loop or recursion that never ends stops its run instead of freezing the page. A task ends when the event loop takes
 * the next, which a message posted at its first read marks.
 */
export const guards: { readonly loopGuard: () => void; readonly callGuard: () => void } = createGuard();

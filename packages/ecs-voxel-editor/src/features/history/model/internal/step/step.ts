// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Snapshot } from "../snapshot/snapshot.js";

/** A step undo or redo returns to: the state, and whether only the selection differs from it. */
export type Step = { readonly snapshot: Snapshot; readonly selectionOnly: boolean };

export * as Step from "./index.js";

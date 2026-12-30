// © 2026 Adobe. MIT License. See /LICENSE for details.
import { StateEffect } from "@codemirror/state";

/**
 * Says what's marked changed where it can move or hide what a resting pointer hovers: problems marked again, which hide
 * their tooltip, or lenses added or removed, which move lines from under the pointer.
 */
export const rehover = StateEffect.define<null>();

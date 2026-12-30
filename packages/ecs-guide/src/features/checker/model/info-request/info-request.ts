// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../../model/index.js";

/** Asks what's at `position` in the file named, of a chapter's files as they are now, examples of `owner`; `serial` tells replies apart. */
export type InfoRequest = { readonly kind: "info"; readonly serial: number; readonly owner: string; readonly files: readonly Source[]; readonly file: string; readonly position: number };

export * as InfoRequest from "./index.js";

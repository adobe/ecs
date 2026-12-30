// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { QuickInfo } from "../quick-info/quick-info.js";

/** What's there, null for nothing; `failure` says why TypeScript itself failed. */
export type InfoReply = { readonly kind: "info"; readonly serial: number; readonly info: QuickInfo | null; readonly failure: string | null };

export * as InfoReply from "./index.js";

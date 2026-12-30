// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Page } from "playwright";

/** What each watched page, and its workers, logged and threw, for a failure's message. */
export const heard = new WeakMap<Page, string[]>();

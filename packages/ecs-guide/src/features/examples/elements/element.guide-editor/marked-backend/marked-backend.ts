// © 2026 Adobe. MIT License. See /LICENSE for details.

/** What a backend gives a system: code, code it would give, code made at registration, or none; and why. */
export type MarkedBackend = { readonly kind: "compiled" | "eligible" | "registration" | "none"; readonly reason?: string };

export * as MarkedBackend from "./index.js";

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { handle } from "../../../compiler/ports/index.js";

/** The compiler's side of its worker, in a module of its own, so its chunk, which a failure to load names, says whose it is. */
export const compilerMain: { readonly handle: (data: unknown) => void } = { handle };

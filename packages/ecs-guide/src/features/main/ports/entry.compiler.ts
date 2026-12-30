// © 2026 Adobe. MIT License. See /LICENSE for details.
import { serve } from "../../../ports/index.js";

/** The compiler's worker (`constant.compiler-main.ts`), which says why when its modules fail to load. */
serve(async () => (await import("./entry.compiler/constant.compiler-main.js")).compilerMain);

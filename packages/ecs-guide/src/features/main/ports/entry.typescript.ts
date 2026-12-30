// © 2026 Adobe. MIT License. See /LICENSE for details.
import { serve } from "../../../ports/index.js";

/** TypeScript's worker (`constant.typescript-main.ts`), which says why when its modules fail to load. */
serve(async () => (await import("./entry.typescript/constant.typescript-main.js")).typescriptMain);

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Tab } from "./internal/type.tab.js";

/** Which tab of the run's window a chapter shows. */
export const tab = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [tab]: { type: Tab; default: "console" };
    }
}

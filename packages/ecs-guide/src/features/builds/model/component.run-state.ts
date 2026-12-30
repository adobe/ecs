// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Where a chapter's latest run is. */
export const runState = Symbol();

type RunState = "waiting" | "compiling" | "running" | "finished" | "failed" | "rejected" | "compiled" | "unavailable" | "retrying";

declare module "@adobe/ecs" {
    interface Components {
        [runState]: { type: RunState; default: "waiting" };
    }
}

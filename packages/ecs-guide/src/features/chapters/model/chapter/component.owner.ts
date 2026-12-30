// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The package it's a chapter of, whose examples its files are. */
export const owner = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [owner]: { type: string; public: "read" };
    }
}

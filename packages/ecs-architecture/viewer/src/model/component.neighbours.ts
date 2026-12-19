// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import type { node } from "./component.node.js";
import type { nodeId } from "./component.node-id.js";

/**
 * The nodes a node is related to: those it refers to, those referring to it, and, for a field a listener gives a
 * system, the event's field it's given, and the other way round.
 */
export const neighbours = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [neighbours]: { type: readonly Entity<[typeof nodeId, typeof node]>[]; thread: "main" };
    }
}

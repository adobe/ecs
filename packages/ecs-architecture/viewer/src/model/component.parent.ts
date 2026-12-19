// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import { node } from "./component.node.js";
import { nodeId } from "./component.node-id.js";

/** The node holding a node: a folder its folders and what they declare, an element its properties and events. */
export const parent = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [parent]: { type: Entity<[typeof nodeId, typeof node]>; reference: "owner" };
    }
}

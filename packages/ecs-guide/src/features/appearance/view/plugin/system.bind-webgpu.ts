// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { webgpu } from "../../model/index.js";
import { note } from "./resource.note.js";

/** Says whether this browser has WebGPU. */
export const bindWebgpu: System = System.create({
    readonly: true,
    resources: { is: [note], changed: [webgpu] },
}, ({ resources }) => {
    resources[note].webgpu = resources[webgpu];
});

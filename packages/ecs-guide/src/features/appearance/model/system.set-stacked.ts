// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { stacked } from "./resource.stacked.js";

/** Takes whether the page is narrow enough to stack its columns. */
export const setStacked: System<{ readonly stacked: boolean }> = System.create({}, ({ resources }, input: { readonly stacked: boolean }) => {
    resources[stacked] = input.stacked;
});

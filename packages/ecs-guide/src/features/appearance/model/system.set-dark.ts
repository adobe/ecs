// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { dark } from "./resource.dark.js";

/** Takes the color scheme the system prefers. */
export const setDark: System<{ readonly dark: boolean }> = System.create({}, ({ resources }, input: { readonly dark: boolean }) => {
    resources[dark] = input.dark;
});

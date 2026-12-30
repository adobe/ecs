// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { proseWidth } from "./resource.prose-width.js";

/** The prose's width as the reader dragged or keyed the splitter beside it. */
export const setProseWidth: System<{ readonly width: number }> = System.create({}, ({ resources }, input: { readonly width: number }) => {
    resources[proseWidth] = input.width;
});

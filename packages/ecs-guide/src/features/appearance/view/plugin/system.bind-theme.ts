// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { dark } from "../../model/index.js";
import { theme } from "./resource.theme.js";

/** Colors the page light or dark, as the system prefers. */
export const bindTheme: System = System.create({
    readonly: true,
    resources: { is: [theme], changed: [dark] },
}, ({ resources }) => {
    resources[theme].setAttribute("color", resources[dark] ? "dark" : "light");
});

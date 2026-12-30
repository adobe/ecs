// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { fromDevServer } from "./function.from-dev-server.js";

it("knows the dev server's lines by where they come from, not by what they say", () => {
    expect(fromDevServer("Error\n    at console.debug (http://localhost:5173/@vite/client:802:9)")).toBe(true);
    expect(fromDevServer("Error\n    at main (http://localhost:5173/node_modules/@adobe/ecs/src/guide/systems.ts:60:13)")).toBe(false);
});

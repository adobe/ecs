// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { plain } from "./function.plain.js";

describe("plain", () => {
    it("leaves out readonly", () => {
        expect(plain("readonly string[]")).toBe("string[]");
    });

    it("names an entity of an archetype's TypeSpace by the TypeSpace, through namespaces and in arrays", () => {
        expect(plain("Entity<typeof Model.components>")).toBe("Entity<Model>");
        expect(plain("readonly Entity<typeof Shapes.Circle.components>[]")).toBe("Entity<Shapes.Circle>[]");
        expect(plain("{ a: Entity<typeof Model.components>; b: Entity<typeof Todo.components> }")).toBe("{ a: Entity<Model>; b: Entity<Todo> }");
    });

    it("leaves any other entity type as written", () => {
        expect(plain("Entity")).toBe("Entity");
        expect(plain("Entity<typeof Node>")).toBe("Entity<typeof Node>");
        expect(plain("Entity<[typeof transform, typeof health]>")).toBe("Entity<[typeof transform, typeof health]>");
        expect(plain("Entity<typeof model.components>")).toBe("Entity<typeof model.components>");
    });
});

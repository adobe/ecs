// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Generator } from "../internal/generator/generator.js";

/** An entity's components, each present or not. */
export type Reference = {
    position?: { x: number; y: number };
    velocity?: { x: number; y: number };
    data?: { thingy: number; dingy: number; mingy: boolean; seed: number; rng: Generator; numgy: number };
    player?: { rng: Generator; type: number };
    health?: { hp: number; maxhp: number; status: number };
    damage?: { atk: number; def: number };
    sprite?: { character: number };
};

export * as Reference from "./index.js";

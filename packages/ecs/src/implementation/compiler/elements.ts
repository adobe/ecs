// © 2026 Adobe. MIT License. See /LICENSE for details.
import { number, type ArraySource, type Expression } from './ir.js';

/** Whether an array has an element at `element`: an integer from 0 below its length. */
export const hasElement = (array: ArraySource, element: Expression): Expression => {
    const below: Expression = { kind: "binary", operator: "<", left: element, right: { kind: "arrayLength", array } };
    if (element.kind === "number") return Number.isInteger(element.value) && element.value >= 0 ? below : { kind: "boolean", value: false };
    const whole: Expression = { kind: "binary", operator: "===", left: { kind: "math", name: "trunc", arguments: [element] }, right: element };
    return [{ kind: "binary", operator: ">=", left: element, right: number(0) } as const, whole].reduce<Expression>((all, test) => ({ kind: "logical", operator: "&&", left: all, right: test }), below);
};

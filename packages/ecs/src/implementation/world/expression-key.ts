// © 2026 Adobe. MIT License. See /LICENSE for details.

/** An expression, or part of one, as text two share only when alike, every number in them the same as `Object.is` compares it, which JSON doesn't tell for -0, NaN and the infinities. */
export const expressionKey = (value: unknown): string => {
    if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
    if (Array.isArray(value)) return `[${value.map(expressionKey).join(",")}]`;
    if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "undefined";
    return `{${Object.entries(value).map(([name, item]) => `${JSON.stringify(name)}:${expressionKey(item)}`).join(",")}}`;
};

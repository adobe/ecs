// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A value as code: JSON, but -0 and the numbers JSON can't write as themselves. */
export const codeOf = (value: unknown): string => {
    if (Object.is(value, -0)) return "-0";
    if (typeof value === "number" && !Number.isFinite(value)) return Number.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity";
    if (Array.isArray(value)) return `[${value.map(codeOf).join(",")}]`;
    if (typeof value === "object" && value !== null) return `{${Object.entries(value).map(([field, item]) => `${JSON.stringify(field)}:${codeOf(item)}`).join(",")}}`;
    return JSON.stringify(value);
};

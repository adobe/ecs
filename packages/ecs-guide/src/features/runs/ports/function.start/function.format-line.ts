// © 2026 Adobe. MIT License. See /LICENSE for details.
import { inspect } from "./function.inspect.js";
import { tryRead } from "./function.try-read.js";
import { written } from "./function.written.js";

/** The prototypes of the built-in classes, whose `toString` `%s` doesn't call. */
const builtIns: ReadonlySet<unknown> = new Set([
    Object, Error, Array, Map, Set, Date, RegExp, Function, Number, Boolean, String, Symbol, BigInt, Promise, ArrayBuffer, DataView, WeakMap, WeakSet,
    Object.getPrototypeOf(Uint8Array),
].map(constructor => constructor.prototype));

/** Whether an object has a `toString` of its own or its class's, which `%s` calls, rather than a built-in class's. */
const ownToString = (value: object): boolean => tryRead(() => {
    for (let object: object | null = value; object !== null; object = Object.getPrototypeOf(object)) {
        if (Object.prototype.hasOwnProperty.call(object, "toString")) return !builtIns.has(object);
    }
    return false;
}, false);

const numberOf = (value: unknown, read: (value: unknown) => number): string => {
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "symbol") return "NaN";
    const number = tryRead(() => read(value), Number.NaN);
    return Object.is(number, -0) ? "-0" : String(number);
};

/** What a format specifier writes for `value`, as node's `formatWithOptions` does. */
const specified = (specifier: string, value: unknown): string => {
    switch (specifier) {
        case "s":
            if (typeof value === "string") return value;
            if (typeof value !== "object" || value === null) return inspect(value);
            if (!(value instanceof Date) && ownToString(value)) return tryRead(() => String(value), inspect(value, 0));
            return inspect(value, 0);
        case "d": return numberOf(value, Number);
        case "i": return numberOf(value, item => Number.parseInt(String(item)));
        case "f": return numberOf(value, item => Number.parseFloat(String(item)));
        case "j": return tryRead(() => JSON.stringify(value) ?? "undefined", "[Circular]");
        case "o": return inspect(value, 4, true);
        case "O": return inspect(value);
        default: return "";
    }
};

/**
 * A console call's values as one line, as node writes it: a first string's `%s`, `%d`, `%i`, `%f`, `%j`, `%o`, `%O`
 * and `%c` take the values after it, `%%` is a percent sign, and the rest follow, strings as they are.
 */
export const formatLine = (values: readonly unknown[]): string => {
    const [first, ...rest] = values;
    if (typeof first !== "string" || rest.length === 0) return values.map(written).join(" ");
    let next = 0;
    const formatted = first.replace(/%([sdifjoOc%])/g, (whole, specifier: string) => {
        if (specifier === "%") return "%";
        if (next >= rest.length) return whole;
        return specified(specifier, rest[next++]);
    });
    return [formatted, ...rest.slice(next).map(written)].join(" ");
};

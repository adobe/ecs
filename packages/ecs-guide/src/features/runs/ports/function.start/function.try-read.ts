// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Reads what a value may refuse to give, as a revoked proxy or a throwing getter does; `fallback` when it throws. */
export const tryRead = <T>(read: () => T, fallback: T): T => {
    try {
        return read();
    } catch {
        return fallback;
    }
};

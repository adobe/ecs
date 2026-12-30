// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Stops every one of `disconnects`, as one. */
export const all = (...disconnects: readonly (() => void)[]): (() => void) => () => {
    for (const disconnect of disconnects) disconnect();
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { budget } from "./function.create-guard/constant.budget.js";

/** How many checks pass between reads of the time, a power of two. */
const every = 1024;

/** Checks that stop a task running past `budget`: a loop's and a function's, counted together. */
export const createGuard = (now: () => number = () => performance.now(), nextTask: (callback: () => void) => void = callback => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
        channel.port1.close();
        callback();
    };
    channel.port2.postMessage(null);
}) => {
    let checks = 0;
    let started: number | null = null;
    const check = (what: string): void => {
        if ((++checks & (every - 1)) !== 0) return;
        const time = now();
        if (started === null) {
            started = time;
            nextTask(() => { started = null; });
            return;
        }
        if (time - started > budget) throw new RangeError(`${what} ran for over ${budget / 1000} s; the run stopped`);
    };
    return {
        loopGuard: (): void => check("This loop"),
        callGuard: (): void => check("These calls"),
    };
};

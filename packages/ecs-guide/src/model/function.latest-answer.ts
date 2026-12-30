// © 2026 Adobe. MIT License. See /LICENSE for details.
import { latest } from "./function.latest.js";

/**
 * Answers requests one at a time, as `latest` handles them: a request answered once a later one was asked, or
 * superseded while it waited, gets `none`, so only the newest's answer is ever used.
 */
export const latestAnswer = <T, R>(answer: (request: T) => Promise<R>, none: R): ((request: T) => Promise<R>) => {
    let newest = 0;
    const ask = latest<{ readonly request: T; readonly serial: number; readonly resolve: (result: R) => void }>(async ({ request, serial, resolve }) => {
        const result = await answer(request);
        resolve(serial === newest ? result : none);
    }, ({ resolve }) => resolve(none));
    return request => new Promise<R>(resolve => ask({ request, serial: ++newest, resolve }));
};

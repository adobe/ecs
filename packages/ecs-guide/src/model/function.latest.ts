// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * Handles one request at a time, the newest asked for: a request still waiting when a later one arrives is passed to
 * `superseded` instead, so work never backs up behind requests already out of date.
 */
export const latest = <T>(handle: (request: T) => Promise<void>, superseded: (request: T) => void): ((request: T) => void) => {
    let waiting: { readonly request: T } | null = null;
    let busy = false;
    const drain = async (): Promise<void> => {
        busy = true;
        while (waiting !== null) {
            const { request } = waiting;
            waiting = null;
            await handle(request);
        }
        busy = false;
    };
    return request => {
        if (waiting !== null) superseded(waiting.request);
        waiting = { request };
        if (!busy) void drain();
    };
};

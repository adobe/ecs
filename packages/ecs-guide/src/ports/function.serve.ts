// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Unavailable } from "./internal/unavailable/unavailable.js";

/**
 * Serves a worker's messages with what `load` gives, once it loads, holding those that arrive before. A worker whose
 * modules failed to load says why, as `Unavailable`, where an entry that failed to load would only fail the worker.
 */
export const serve = (load: () => Promise<{ readonly handle: (data: unknown) => void }>): void => {
    const held: unknown[] = [];
    let handle: ((data: unknown) => void) | null = null;
    addEventListener("message", event => {
        if (handle === null) held.push(event.data);
        else handle(event.data);
    });
    load().then(loaded => {
        handle = loaded.handle;
        for (const data of held.splice(0)) loaded.handle(data);
    }, (error: unknown) => {
        const unavailable: Unavailable = { kind: "unavailable", reason: error instanceof Error ? error.message : String(error) };
        postMessage(unavailable);
    });
};

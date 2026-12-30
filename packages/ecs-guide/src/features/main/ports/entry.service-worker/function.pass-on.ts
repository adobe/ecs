// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A response to `request` from the network: a request the network failed, as it may while the server
 * is busy, is made once more, unless whoever asked has given up on it, and one failed again is a network error, as
 * the browser gives one, rather than a rejection, which the browser reports as the worker's own failure.
 */
export const passOn = async (request: Request, network: (request: Request) => Promise<Response> = request => fetch(request)): Promise<Response> => {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            return await network(request);
        } catch {
            if (request.signal.aborted) break;
        }
    }
    return Response.error();
};

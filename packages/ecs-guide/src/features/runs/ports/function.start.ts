// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { RunMessage } from "../model/index.js";
import { captureConsole } from "./function.start/function.capture-console.js";
import { describeError } from "./function.start/function.describe-error.js";
import { checksTypesOnly } from "./function.start/function.checks-types-only.js";

/** Calls `rendered` once something is first put in `output`. */
const watchOutput = (output: Element, rendered: () => void): void => {
    const observer = new MutationObserver(() => {
        observer.disconnect();
        rendered();
    });
    observer.observe(output, { childList: true });
};

/**
 * Loads a run's modules, relative to its frame's page, then awaits each one's `main`, telling the page that framed it
 * what's logged, when it first renders into `#output`, and how it ended: a module that fails to load or a `main` that
 * rejects fails the run, its error the last line.
 */
export const start = async (run: number, modules: readonly string[]): Promise<void> => {
    const post = (message: RunMessage): void => parent.postMessage(message, location.origin);
    const take = captureConsole(entries => post({ kind: "logs", run, entries }));
    const output = document.querySelector("#output");
    if (output !== null) watchOutput(output, () => post({ kind: "rendered", run }));
    const fail = (error: unknown): void => {
        take();
        post({ kind: "logs", run, entries: [{ level: "uncaught", text: `Uncaught ${describeError(error)}` }] });
        post({ kind: "failed", run });
    };
    const loaded: { readonly name: string; readonly module: unknown }[] = [];
    for (const module of modules) {
        try {
            loaded.push({ name: module.slice(module.lastIndexOf("/") + 1), module: await import(/* @vite-ignore */ new URL(module, location.href).href) });
        } catch (error) {
            return fail(error);
        }
    }
    for (const { name, module } of loaded) {
        const main: unknown = Reflect.get(Object(module), "main");
        // A type test shows what TypeScript reports, and runs nothing; any other example is a program.
        if (typeof main !== "function") {
            if (checksTypesOnly(name)) continue;
            return fail(new Error(`${name} exports no main, which runs it`));
        }
        try {
            const done: unknown = Reflect.apply(main, undefined, []);
            await done;
        } catch (error) {
            return fail(error);
        }
    }
    take();
    post({ kind: "finished", run });
};

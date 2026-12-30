// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import type { Diagnostic, Source } from "../../../model/index.js";
import type { FileSystems } from "../../compiler/model/index.js";
import type { Builds } from "../model/index.js";
import { createChecker } from "./function.create-builds/function.create-checker.js";
import { createRuns } from "./function.create-builds/function.create-runs.js";

type BuildEvents = {
    readonly "guide-checked": CustomEvent<{ readonly chapter: Entity; readonly revision: number; readonly diagnostics: readonly Diagnostic[] }>;
    readonly "guide-retrying": CustomEvent<{ readonly chapter: Entity; readonly revision: number; readonly reason: string }>;
    readonly "guide-compiled": CustomEvent<{
        readonly chapter: Entity; readonly revision: number; readonly run: number; readonly diagnostics: readonly Diagnostic[]; readonly page: string | null;
        readonly systems: readonly FileSystems[]; readonly compiled: boolean; readonly failed: boolean;
    }>;
};

/** How long files stay unchanged before each is checked and compiled, in milliseconds. */
const quiet = { check: 150, compile: 350 };

/** A failure of TypeScript or the compiler themselves, as a problem of the chapter's, at no place in its files. */
const problemOf = (kind: Diagnostic["kind"], message: string): Diagnostic => ({ kind, severity: "error", file: "", message, line: null, column: null, length: null });

/** The guide's workers, as the app starts them: their entries, which its bundler builds, are the app's. */
type Programs = {
    readonly compiler: () => Worker;
    readonly typescript: () => Worker;
    /** Where the service worker serving runs' files is, and the runtime a run's frame loads first. */
    readonly serviceWorkerUrl: string;
    readonly runtimeUrl: string;
};

/** Starts the builds, dispatching their results on `root`. */
export const createBuilds = (root: HTMLElement, programs: Programs): Builds => {
    const checker = createChecker(programs.typescript);
    const runs = createRuns(programs);
    const built = new Set<Entity>();
    /** Each chapter's files as last requested, and their package, which a request for what's at a place reads the others of. */
    const requested = new Map<Entity, { readonly files: readonly Source[]; readonly owner: string }>();
    const timers = new Map<Entity, { check: ReturnType<typeof setTimeout>; compile: ReturnType<typeof setTimeout> }>();
    const send = <K extends keyof BuildEvents>(type: K, detail: BuildEvents[K]["detail"]): void => {
        root.dispatchEvent(new CustomEvent(type, { detail }));
    };
    return {
        info: (chapter, file, code, position) => {
            const last = requested.get(chapter);
            if (last === undefined) return Promise.resolve(null);
            const { files, owner } = last;
            const current = files.some(source => source.name === file) ? files.map(source => source.name === file ? { name: file, code } : source) : [...files, { name: file, code }];
            return checker.info(owner, current, file, position);
        },
        request: (chapter, revision, files, owner) => {
            requested.set(chapter, { files, owner });
            const pending = timers.get(chapter);
            if (pending !== undefined) {
                clearTimeout(pending.check);
                clearTimeout(pending.compile);
            }
            const first = !built.has(chapter);
            built.add(chapter);
            const check = setTimeout(() => void checker.check(owner, files).then(({ diagnostics, failure }) =>
                send("guide-checked", { chapter, revision, diagnostics: failure === null ? diagnostics : [problemOf("typescript", failure)] })), first ? 0 : quiet.check);
            const compile = setTimeout(() => {
                timers.delete(chapter);
                void runs.compile(owner, files, reason => send("guide-retrying", { chapter, revision, reason })).then(({ run, diagnostics, page, compiled, systems, failure, superseded }) => {
                    // A request a later one replaced is that one's to answer.
                    if (superseded) return;
                    send("guide-compiled", { chapter, revision, run, page, compiled, systems, diagnostics: failure === null ? diagnostics : [problemOf("build", failure)], failed: failure !== null });
                });
            }, first ? 0 : quiet.compile);
            timers.set(chapter, { check, compile });
        },
    };
};

declare global {
    interface HTMLElementEventMap extends BuildEvents {}
}

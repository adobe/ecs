# CLAUDE.md

The ECS (`packages/ecs`, published as `@adobe/ecs`) and its samples. Each package's own CLAUDE.md guides work in it;
`packages/ecs/CLAUDE.md` holds the ECS's rules, which its samples follow too.

## Dependency overrides

Keep any override these packages need scoped to the dependency it fixes (`"parent>child"`), in `pnpm-workspace.yaml`.

## Writing

Write for a reader who sees only the finished thing: the code, the doc, the README. They never saw the request, the
conversation, the diff or the alternatives. Tell them what it is and what it does.

- **Names first.** Code documents itself through names. Comment only what the code and its names can't show: an
  invariant, a unit, a constraint that isn't visible, why a surprising choice is correct.
- **Test each sentence:** would it still be true, and still matter, if the code had always been this way? If not,
  cut it or move it where it belongs.
- **Where things go instead:**

  | What | Where |
  |---|---|
  | Why it changed, and what it replaced | the commit message or PR |
  | A regression it guards against | a test that states it |
  | Work left, open questions | follow-ups |

- **Cut, for example:**
  - "uses X because Y", when the reader doesn't need Y to use X;
  - "X, not B, C or D": say what is done;
  - "previously", "now", "instead of", "moved from", "whose source of truth is…".

## Layout

A feature's or package's root folder holds only its public exports, one file per export, named after it, and their
tests. Its implementation lives in folders below. Nothing outside a feature imports below its root, and within a
package only its entry file re-exports.

## The guide

Every library has a section of the guide. Its chapters are in its own `src/guide`, listed by a `README.md` there, each
its prose, `name.md`, a program, `name.ts`, and what it prints, `name.out`; its package.json's `guide` field
names, in `files`, what the guide's in-browser compiler reads of it; it's a dependency of `ecs-guide`; and its
`src/guide/guide.test.ts` passes its chapters to `ecs-guide-checks`, with what each teaches and the changes that take
each point away, which its output must catch. A chapter's output is the same with a GPU or without one.

## Never use top-level await

Do not use `await` at module top level in any package's sources. Defer async work to a lazy-init pattern: store the
in-flight promise in a closure and `await` it inside the functions that need it.

**Why:** Bundlers (Rolldown / Vite 8) wrap any module containing top-level await, and every module that transitively
imports it, in an async lazy-init function. When those wrappers take part in an import cycle, the cycle becomes a
circular-await chain and the bundled graph deadlocks silently, while native ESM in dev appears fine.

## Workspace script conventions

The root and CI never name individual packages. They invoke uniform recursive scripts (`pnpm -r run <script>`), which
pnpm runs in dependency order and skips for packages that don't define the script. Each package owns *how* it does each
step, so a new package needs no edit to any central list but `pnpm-workspace.yaml`, which lists packages explicitly.
The tools every package builds with are pinned in its `overrides`.

Standard script names a package may define:

- **`build`**: produce dist or a bundle; must fail on type or bundler errors.
- **`typecheck`**: type-check (usually `tsc -b` or `tsc --noEmit`).
- **`test`**: run the package's *complete* suite, self-contained and runnable in CI. A package that needs a browser
  installs and drives it itself. Keep long or optional lanes under suffixed names (`test:perf`) that CI doesn't call.
- **`lint`**: lint the package.
- **`dev`**: local dev or watch. A page served from the workspace's packages builds them first, as they're served
  from their `dist`, which a failed build leaves stale: `test -n "$ECS_DEPENDENCIES_BUILT" || pnpm --filter
  "$npm_package_name^..." run build && vite`, so a build error stops it. The workspace's `dev` builds them once and
  sets `ECS_DEPENDENCIES_BUILT`; `scripts/check-workspace-conventions.mjs` checks every such `dev`.
- **`docs`**: generate the package's documentation (typedoc). What a package publishes to the GitHub Pages site is
  its `pages` field: a list of `{ "from", "to" }`, a folder of the package and its path on the site (`"."` for the
  root). The docs workflow runs `pnpm -r run build` and `pnpm -r run docs`, then `scripts/collect-pages.mjs` copies
  every package's `pages`.

Publishing is governed only by the `private` field: `pnpm -r publish` publishes every package with `private: false` and
skips the rest. Every package sets `private` explicitly. Samples are `private: true`, and every library is published
publicly from the start: `private: false`, `publishConfig` with `"access": "public"`, `independentVersion: true`, and
`LICENSE` among its files, as `ecs-gpu`'s are. Don't add a `publish-public`
or similar script. `scripts/check-workspace-conventions.mjs` (`pnpm run check:workspace`, run in CI) enforces these.

A package is released by raising its version: once CI passes on `main`, `.github/workflows/publish.yml` publishes every
package whose version isn't on npm yet, through npm's trusted publishing, with no token. A new library is published by
hand once, so npm knows it, and then trusts the workflow: its settings on npmjs.com name `adobe/ecs`, `publish.yml` and
the `npm` environment.

## Checks

Before every push, delete every `*.tsbuildinfo` under `packages`, then run `pnpm run check:workspace`, `pnpm run build`
and `pnpm test` at the root, on a machine with a GPU and several hardware threads. That's every package's whole suite,
not the tests a change seems to touch: a version bump alone changes every id the tests check (`@adobe/ecs@<version>/…`).
CI passing doesn't replace this run. CI's runners have no GPU and few threads, and their software WebGPU is too slow, so
with `CI` set the browsers start without WebGPU and the tests that need a GPU skip (`ECS_GPU=1` runs them anyway), as
do the flaky ones below: the local run is the only one that covers them.

CI runs no flaky test. A test that fails on CI and passes on a rerun is skipped there (`it.skipIf(process.env["CI"] !==
undefined)`, with a comment pointing at its entry in `packages/ecs/followups.md`), still run locally, and enabled on CI
again once it's hardened.

## The architecture standard

`AGENTS.md`, `.claude/rules/ecs/` and `.github/instructions/ecs/` are the rules of `@adobe/ecs-architecture`'s
standard for applications, written by `ecs-architecture agents`: never edit them. The four sample apps (todo,
particles, views and transfers) follow it, and their tests run `ecs-architecture check`. The libraries keep the layout
above, so where a rule for applications disagrees with it, a library follows its own layout.

@AGENTS.md

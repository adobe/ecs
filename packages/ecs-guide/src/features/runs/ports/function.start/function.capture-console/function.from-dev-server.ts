// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Whether a console call comes from the dev server's client, which loads in a run's frame served from it. */
export const fromDevServer = (stack: string): boolean => /\/@vite\/client\b/.test(stack);

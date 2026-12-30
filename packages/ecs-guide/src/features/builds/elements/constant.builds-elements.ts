// © 2026 Adobe. MIT License. See /LICENSE for details.
import { GuideCompiled } from "./element.guide-compiled.js";
import { GuideConsole } from "./element.guide-console.js";
import { GuideOutput } from "./element.guide-output.js";
import { GuideProblems } from "./element.guide-problems.js";
import { GuideStatus } from "./element.guide-status.js";
import { GuideTabs } from "./element.guide-tabs.js";

/** The builds feature's elements by their tag names, as its view defines them. */
export const buildsElements: { readonly "guide-compiled": typeof GuideCompiled; readonly "guide-console": typeof GuideConsole; readonly "guide-output": typeof GuideOutput; readonly "guide-problems": typeof GuideProblems; readonly "guide-status": typeof GuideStatus; readonly "guide-tabs": typeof GuideTabs } = { "guide-compiled": GuideCompiled, "guide-console": GuideConsole, "guide-output": GuideOutput, "guide-problems": GuideProblems, "guide-status": GuideStatus, "guide-tabs": GuideTabs };

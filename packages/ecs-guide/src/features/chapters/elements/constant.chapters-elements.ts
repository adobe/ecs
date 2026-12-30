// © 2026 Adobe. MIT License. See /LICENSE for details.
import { GuideNav } from "./element.guide-nav.js";
import { GuideProse } from "./element.guide-prose.js";

/** The chapters feature's elements by their tag names, as its view defines them. */
export const chaptersElements: { readonly "guide-nav": typeof GuideNav; readonly "guide-prose": typeof GuideProse } = { "guide-nav": GuideNav, "guide-prose": GuideProse };

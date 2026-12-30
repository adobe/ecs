// © 2026 Adobe. MIT License. See /LICENSE for details.
import { GuideEditor } from "./element.guide-editor.js";
import { GuideFiles } from "./element.guide-files.js";
import { GuideReset } from "./element.guide-reset.js";

/** The examples feature's elements by their tag names, as its view defines them. */
export const examplesElements: { readonly "guide-editor": typeof GuideEditor; readonly "guide-files": typeof GuideFiles; readonly "guide-reset": typeof GuideReset } = { "guide-editor": GuideEditor, "guide-files": GuideFiles, "guide-reset": GuideReset };

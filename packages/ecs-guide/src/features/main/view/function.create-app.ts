// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Plugin, World, workers } from "@adobe/ecs";
import { root } from "../../../view/index.js";
import * as AppearanceView from "../../appearance/view/index.js";
import { builds } from "../../builds/model/index.js";
import * as BuildsModel from "../../builds/model/index.js";
import { createBuilds } from "../../builds/ports/index.js";
import * as BuildsView from "../../builds/view/index.js";
import { Chapter, renderProse } from "../../chapters/model/index.js";
import * as ChaptersView from "../../chapters/view/index.js";
import { chapters } from "../../content/model/index.js";
import { addExamples } from "../../examples/model/index.js";
import * as ExamplesModel from "../../examples/model/index.js";
import * as ExamplesView from "../../examples/view/index.js";
import runtimeUrl from "../ports/entry.runtime.ts?worker&url";
import serviceWorkerUrl from "../ports/entry.service-worker.ts?worker&url";

type App = { readonly world: World; readonly dispose: () => Promise<void> };

/**
 * Starts the guide on the page within `element`: a world holding it as the guide's root, where each feature's view
 * finds its elements, and the builds, whose workers' entries are the app's; then the guide's chapters and their
 * examples, and every feature's plugin, connected once they're there for the page's address to show one.
 */
export const createApp = async (element: HTMLElement): Promise<App> => {
    const world = World.create({
        [workers]: 0,
        [root]: element,
        [builds]: createBuilds(element, {
            compiler: () => new Worker(new URL("../ports/entry.compiler.ts", import.meta.url), { type: "module" }),
            typescript: () => new Worker(new URL("../ports/entry.typescript.ts", import.meta.url), { type: "module" }),
            serviceWorkerUrl,
            runtimeUrl,
        }),
    });
    await world.run(Chapter.add, { chapters: chapters.map(item => ({ slug: item.slug, title: item.title, part: item.part, package: item.package, prose: renderProse(item.prose) })) });
    await world.run(addExamples, { examples: chapters.map(item => ({ slug: item.slug, files: item.files.map(file => ({ name: file.name, code: file.source })) })) });
    const plugins = Plugin.start(world, [ExamplesModel.plugin, BuildsModel.plugin, ChaptersView.plugin, ExamplesView.plugin, BuildsView.plugin, AppearanceView.plugin], { [root]: element });
    return {
        world,
        dispose: async () => {
            plugins[Symbol.dispose]();
            await world.dispose();
        },
    };
};

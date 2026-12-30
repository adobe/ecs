// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter, shown } from "../../model/index.js";
import { nav } from "./resource.nav.js";
import { proseElement } from "./resource.prose-element.js";

/** Shows the shown chapter: selected in the navigation, its prose, and its title in the page's. */
export const bindShown: System = System.create({
    readonly: true,
    components: { with: [shown, Chapter.slug, Chapter.title, Chapter.prose], changed: [shown] },
    resources: { is: [nav, proseElement] },
}, (row, { resources }) => {
    resources[nav].selected = row[Chapter.slug];
    resources[proseElement].heading = row[Chapter.title];
    resources[proseElement].html = row[Chapter.prose];
    document.title = `${row[Chapter.title]} · ECS Guide`;
});

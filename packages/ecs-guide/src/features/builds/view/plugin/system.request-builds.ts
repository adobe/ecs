// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter } from "../../../chapters/model/index.js";
import { revision, sources } from "../../../examples/model/index.js";
import { builds } from "../../model/index.js";

/** Sends each revision of a chapter's files to be checked and compiled. */
export const requestBuilds: System = System.create({
    readonly: true,
    components: { with: [revision, sources, Chapter.owner], changed: [revision] },
    resources: { is: [builds] },
}, (row, { resources }) => {
    if (row[revision] > 0 && row[sources].length > 0) resources[builds].request(row.entity, row[revision], row[sources], row[Chapter.owner]);
});

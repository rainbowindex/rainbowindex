/**
 * The fixture stylesheets suites share, named for what is in them.
 *
 * The same few themes were written out suite by suite under colliding names:
 * `THEME` held an activated brand palette in one file, an unactivated one in a
 * second and a zebra palette in a third, and `TOKENS` four different texts. A
 * name that says the content — and whether the line that makes a stylesheet an
 * entry is in it, which is what most of those tests turn on — lets a reader
 * tell whether two suites share a theme by design, and moving a case between
 * files keeps its fixture.
 *
 * `*_COLOR` and the like are a declaration alone, which a token file holds;
 * `*_THEME` is the same declaration as an entry, the activation line first
 * (`entry`, test-project.ts). Each is written as a file would be, one
 * declaration a line.
 */

import { entry } from "../fs/test-project.js";

/** The brand palette most suites theme with: one generative colour. */
export const BRAND_COLOR = "@color {\n\tbrand: 0.18 330;\n}\n";

/** {@link BRAND_COLOR} as an entry. */
export const BRAND_THEME: string = entry(BRAND_COLOR);

/** A spacing base of half a rem, the one the brand fixtures pair with. */
export const SPACING_BASE = "@spacing {\n\tbase: 0.5rem;\n}\n";

/** {@link BRAND_COLOR} and {@link SPACING_BASE}, as one token file. */
export const BRAND_SPACING: string = BRAND_COLOR + SPACING_BASE;

/** A palette an admin area adds beside the brand. */
export const ADMIN_COLOR = "@color {\n\tadmin: 0.18 120;\n}\n";

/** A named radius, for the `rounded-card` a fixture app writes. */
export const RADII = "@rounded {\n\tcard: 1.25rem;\n}\n";

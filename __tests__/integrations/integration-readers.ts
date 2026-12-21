/**
 * The probe colour the parity suites ask each integration about, and how they
 * read it off what an integration made of a project: a snapshot module's code,
 * and compiled CSS.
 */

import { readRules } from "../helpers/engine/compiled-css.js";

/** The colour only the route under test reaches. */
export const PROBE = "probe";

/** The class a source names to use the probe colour. */
export const PROBE_CLASS = `bg-${PROBE}-500`;

/** Whether a snapshot module's code publishes the probe colour. */
export function publishesProbe(code: string): boolean {
	return code.includes(`"${PROBE}"`);
}

/** Whether compiled CSS holds the probe class's rule: the compile read the colour, and a source used it. */
export function compilesProbe(css: string): boolean {
	return readRules(css).some(({ selector }) => selector === `.${PROBE_CLASS}`);
}

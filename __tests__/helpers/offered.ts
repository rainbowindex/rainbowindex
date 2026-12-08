/**
 * What a theme offers: every class the enumeration gives under it
 * (`enumerateClassNames`, src/utilities/enumerate.ts) — what completion lists
 * and the merge parity walks — read once per theme.
 *
 * Enumerating probes the resolver once per candidate, so a suite that asks
 * whether a class is offered, in many tests or many suites, reads the one
 * enumeration of its theme here rather than enumerating again.
 */

import {
	type ClassTemplate,
	type EnumeratedClass,
	enumerateClassNames,
} from "../../src/utilities/enumerate.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { asTheme, type ThemeSource } from "./theme.js";

/** What one theme offers: the classes and templates it enumerates, each class by name, and the names. */
export interface Offered {
	/** Every finite class, probed valid, sorted by name. */
	readonly classes: readonly EnumeratedClass[];
	/** The families whose value space is open, offered as snippets. */
	readonly templates: readonly ClassTemplate[];
	readonly byName: ReadonlyMap<string, EnumeratedClass>;
	readonly names: ReadonlySet<string>;
}

/** Each resolved theme's enumeration, once read. */
const byTheme = new WeakMap<ResolvedTheme, Offered>();
/** Each stylesheet's, since a stylesheet resolves to a fresh theme each time it is read. */
const byCSS = new Map<string, Offered>();

function enumerated(theme: ResolvedTheme): Offered {
	const { classes, templates } = enumerateClassNames(theme);
	const byName = new Map(classes.map((entry) => [entry.name, entry]));
	return { classes, templates, byName, names: new Set(byName.keys()) };
}

/**
 * What `theme` offers (`asTheme`, theme.ts: the shipped defaults for `""`),
 * enumerated the first time it is asked and the same object after: one
 * resolved theme, or one stylesheet's text, is enumerated once per test file.
 *
 *     expect(offered().names.has("p-4")).toBe(true);
 *     expect(offered("@utility card { padding: 1rem; }").byName.get("card")?.kind).toBe("custom");
 */
export function offered(theme: ThemeSource = ""): Offered {
	if (typeof theme === "string" && theme !== "") {
		let read = byCSS.get(theme);
		if (read === undefined) {
			read = offered(asTheme(theme));
			byCSS.set(theme, read);
		}
		return read;
	}
	const resolved = asTheme(theme);
	let read = byTheme.get(resolved);
	if (read === undefined) {
		read = enumerated(resolved);
		byTheme.set(resolved, read);
	}
	return read;
}

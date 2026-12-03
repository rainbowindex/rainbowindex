/**
 * The public builder of a snapshot made by hand: the `register*` calls fill a
 * {@link CompilationContext}, and {@link finalizeCompilationContext} snapshots
 * and publishes it. Nothing in the compiler builds through this: the engine goes
 * straight to `makeSnapshot` (engine/theme-snapshot.ts).
 */

import { diagnostic } from "../diagnostics.js";
import { DEV_CONSOLE } from "../report.js";
import { publishSnapshot } from "./published.js";
import {
	type CompilationSnapshot,
	makeSnapshot,
	nameSets,
	type SnapshotNameSet,
	type UtilityClaim,
} from "./snapshot.js";

/** A snapshot being built: see the module doc. */
export interface CompilationContext extends Record<SnapshotNameSet, Set<string>> {
	/** Names of static `@utility` entries → what each one claims for the merge. */
	customStaticProps: Record<string, UtilityClaim>;
	/** Roots of functional `@utility name-*` entries → what each one claims for the classes under it. */
	customFunctionalProps: Record<string, UtilityClaim>;
}

/** A fresh builder: no claims and no names. A snapshot adds the built-in font slots itself. */
export function createCompilationContext(): CompilationContext {
	return {
		customStaticProps: {},
		customFunctionalProps: {},
		...nameSets(() => new Set<string>()),
	};
}

/**
 * Register a custom utility's CSS properties in the compilation context, which
 * is what it claims for the merge ({@link UtilityClaim}). An empty name is
 * skipped. Development warns about both calls that are almost always a slip.
 * The property list is copied, so a caller that goes on mutating its array
 * cannot reach the claim through it.
 */
export function registerCustomUtility(
	ctx: CompilationContext,
	name: string,
	properties: string[],
	functional = false,
): void {
	if (!name) {
		DEV_CONSOLE.report(
			diagnostic(
				"RI-1301",
				"registerCustomUtility() got an empty name, so it was skipped. Pass a name.",
			),
		);
		return;
	}
	if (properties.length === 0) {
		DEV_CONSOLE.report(
			diagnostic(
				"RI-1302",
				`registerCustomUtility("${name}") got no CSS properties, so the utility won't take part in conflict resolution. Pass the properties it sets.`,
			),
		);
	}
	(functional ? ctx.customFunctionalProps : ctx.customStaticProps)[name] = {
		kind: "props",
		props: [...properties],
	};
}

/** A `register*` call that adds names to one of the context's sets. */
const registerNames =
	(set: SnapshotNameSet) =>
	(ctx: CompilationContext, names: string[]): void => {
		for (const name of names) ctx[set].add(name);
	};

/**
 * Register custom text sizes so the merge function correctly classifies
 * text-{custom} as a font-size utility rather than a color utility.
 */
export const registerCustomTextSizes = registerNames("textSizes");

/**
 * Register custom font family names so the merge function correctly classifies
 * font-{custom} as a font-family utility rather than a font-weight utility.
 */
export const registerCustomFontFamilies = registerNames("fontFamilies");

/**
 * Register the resolved theme's color names so the merge function classifies
 * bare flat colors (border-accent for `@color { accent: … }`) as color
 * utilities rather than width/weight ones. Shaded forms (accent-500) already
 * match the shade pattern and need no registration.
 */
export const registerColorNames = registerNames("colorNames");

/**
 * Snapshot a builder and publish it to the default ri(); the snapshot comes
 * back for a `createRi()`. Later registrations on the builder do not reach it.
 */
export function finalizeCompilationContext(ctx: CompilationContext): CompilationSnapshot {
	const snapshot = makeSnapshot({
		...ctx,
		customFunctionalProps: Object.entries(ctx.customFunctionalProps),
	});
	publishSnapshot(snapshot);
	return snapshot;
}

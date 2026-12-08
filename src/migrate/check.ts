/**
 * What the migrator asks of the project's own files: whether anything an entry
 * imports animates with a set of keyframes, and which of the classes the
 * sources hold the migrated entry rejects. Both read text and a resolver, so
 * the CLI hands them what it read (cli/migrate.ts) and a library caller can ask
 * them the same.
 */

import { analyzeEntry } from "../compile/analyze.js";
import { classifySpecifier } from "../directives/package-imports.js";
import { createClassInspector } from "../engine/inspector.js";
import { MISSING } from "../project/file-miss.js";
import { inlineDirectiveImports } from "../project/imports.js";
import type { ImportResolver } from "../project/resolver.js";
import { stylesheetOf } from "../project/stylesheet.js";
import { hasUnreadImport } from "./imports.js";
import { animatedNames } from "./keyframes.js";

/**
 * Whether anything the entry imports animates with a given `@keyframes` name —
 * or `undefined` when that cannot be answered from the files.
 *
 * `migrateTailwindCSS` reads one string, so it cannot know whether a rule in an
 * imported stylesheet runs the keyframes an `@animate` entry took; without an
 * answer it reports every such name as a manual step, which is honest and, in a
 * project with several imports, noisy. A caller with the files answers it here.
 *
 * It answers only what it read. An import the inliner could not read — a missing
 * file, a `url()` on a CDN — makes every "no" here a guess, and a "no" deletes the
 * keyframes. So a run with anything unread supplies no resolver at all, and the
 * translation's conservative manual step stands for those runs.
 *
 * Every word of an `animation` shorthand counts, not just the position a name
 * would sit in: a false yes leaves a copy of some keyframes in place, and a
 * false no deletes a rule's animation. Only one of those is recoverable.
 *
 * The entry's own declarations are in here too, because the whole inlined text
 * is read. That costs nothing: the translation asks only about names its own
 * carried-through CSS does not mention.
 */
export function animatedByImports(
	original: string,
	entry: string,
	imports: ImportResolver,
): ((name: string) => boolean) | undefined {
	const inlined = inlineDirectiveImports(original, {
		// Tailwind's own stylesheets are what this migration replaces, and reading
		// them costs a megabyte to learn nothing: left unresolved, left in place.
		resolve: (specifier, from) =>
			classifySpecifier(specifier) === "tailwind" ? MISSING : imports(specifier, from),
		from: entry,
	});
	if (hasUnreadImport(inlined.css)) return undefined;
	const names = animatedNames(inlined.css);
	return (name) => names.has(name);
}

/** The classes a person wrote, and how many files they were read from. */
export interface AuthoredClasses {
	readonly classes: ReadonlySet<string>;
	readonly files: number;
}

/** How the project's own classes fare against the migrated theme. */
export interface ClassCheck {
	/**
	 * Whether `rainbowindex/tailwind.css` was read. It carries Tailwind's own
	 * scales, and without it every `text-sm` and `shadow-md` in the project
	 * reads as unresolved — a report that would be alarming and wrong — so the
	 * check is made only when it was.
	 */
	readonly presetResolved: boolean;
	/** The classes that do not resolve, grouped by why. */
	readonly rejected: ReadonlyMap<string, readonly string[]>;
	/** How many distinct classes were checked, and across how many files. */
	readonly scanned: number;
	readonly files: number;
}

/**
 * The `authored` classes checked against the migrated entry `css`, read as the
 * file it is about to be at `from`, with its imports.
 *
 * The preset resolves through the consumer's installed package, which may not
 * be installed yet at migration time, so whether it did is asked of the read
 * itself — the imports it could not open — rather than of whether anything was
 * inlined: an entry that keeps an import of its own that resolves, such as
 * shadcn's `@import "tw-animate-css"`, inlines something either way.
 */
export function checkClasses(
	css: string,
	read: { readonly from: string; readonly imports: ImportResolver },
	{ classes, files }: AuthoredClasses,
): ClassCheck {
	const analysis = analyzeEntry(stylesheetOf(css, read.from, read.imports));
	const presetResolved = !analysis.inlined.unreadImports.some(
		({ specifier }) => classifySpecifier(specifier) === "preset",
	);
	const rejected = new Map<string, string[]>();
	if (presetResolved) {
		const inspector = createClassInspector(analysis.theme);
		for (const className of classes) {
			const validation = inspector.validate(className);
			if (validation.ok) continue;
			const bucket = rejected.get(validation.reason) ?? [];
			bucket.push(className);
			rejected.set(validation.reason, bucket);
		}
	}
	return { presetResolved, rejected, scanned: classes.size, files };
}

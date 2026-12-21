/**
 * What the Tailwind migration suites share.
 *
 * The bar a migrator has to clear is not "it produced a file" but "the file it
 * produced compiles, and compiles to the same thing", so a case reads what the
 * translation wrote through the real compiler, {@link expectMigrated}: with the
 * codes it reports (none unless the case names them), and the classes it
 * resolves and refuses. A migrator that is not idempotent is one nobody dares
 * re-run, so every translation a case makes through {@link migrate} is also
 * held to being a fixed point. And what it leaves a person to do is read one
 * way, {@link expectSteps}: the whole list, in order.
 */

import { expect } from "vitest";
import type { RiCode } from "../../src/diagnostics.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { type ClassInspector, createClassInspector } from "../../src/engine/inspector.js";
import { HEADER } from "../../src/migrate/imports.js";
import type { ManualStepKind } from "../../src/migrate/steps.js";
import {
	type MigrationOptions,
	type MigrationResult,
	migrateTailwindCSS,
} from "../../src/migrate/tailwind.js";
import { PRESET } from "../helpers/engine/shipped-styles.js";
import { readTheme, type ThemeRead } from "../helpers/engine/theme.js";

/**
 * `css` without the header every migration writes ({@link HEADER},
 * migrate/imports.ts): the lines the translation adds to every entry, which a
 * case about what it made of the rest of the file reads past. Matched by the
 * header's own lines, so the header's wording is no part of any case.
 */
export function withoutHeader(css: string): string {
	let out = css;
	for (const line of [HEADER.activation, HEADER.presetComment, HEADER.preset]) {
		out = out.replace(`${line}\n`, "");
	}
	return out;
}

/**
 * `css` translated with `options`, after asserting that translating the result
 * again changes nothing.
 */
export function migrate(css: string, options?: MigrationOptions): MigrationResult {
	const result = migrateTailwindCSS(css, options);
	expect(migrateTailwindCSS(result.css, options).css, "a second run changes nothing").toBe(
		result.css,
	);
	return result;
}

/** `css` with the preset's import, which only a filesystem resolves, and its line end replaced by `by`. */
function replacePresetImport(css: string, by: string): string {
	const at = css.indexOf(HEADER.preset);
	if (at === -1) return css;
	const end = at + HEADER.preset.length;
	return css.slice(0, at) + by + css.slice(css[end] === "\n" ? end + 1 : end);
}

/** A migrated entry compiled: what reading it said, and an inspector over its theme. */
export interface MigratedEntry {
	readonly analysis: ThemeRead;
	readonly inspector: ClassInspector;
}

/** What a case holds a migrated entry to, once it is compiled. */
export interface Migrated {
	/**
	 * Compile it with the real `rainbowindex/tailwind.css` where the preset's
	 * import stands — what a removal is removed from. Without it the import is
	 * dropped, since nothing resolves it here and most cases are about what the
	 * translation contributed.
	 */
	readonly preset?: boolean;
	/** The codes compiling it reports, in order: none unless the case names them. */
	readonly codes?: readonly RiCode[];
	/** Classes that resolve against the migrated theme. */
	readonly resolves?: readonly string[];
	/**
	 * Classes that do not, each because no utility answers to it: a token the
	 * translation removed, rather than a class refused for another reason (an
	 * unknown variant, a bad arbitrary value) that would pass for one.
	 */
	readonly rejects?: readonly string[];
}

/**
 * Assert what `css`, a migrated entry, is once compiled: exactly `codes`
 * reported, every class in `resolves` resolving and every one in `rejects` an
 * unknown utility, each failure naming its class. Answers the compile, for a
 * case that reads more of it ({@link compiled}).
 */
export function expectMigrated(
	css: string,
	{ preset = false, codes = [], resolves = [], rejects = [] }: Migrated = {},
): MigratedEntry {
	const analysis = readTheme(replacePresetImport(css, preset ? `${PRESET}\n` : ""));
	expect(analysis.codes, "what compiling the migrated entry reports").toEqual(codes);
	const inspector = createClassInspector(analysis.theme);
	for (const className of resolves) {
		expect(inspector.validate(className), className).toEqual({ ok: true });
	}
	for (const className of rejects) {
		expect(inspector.validate(className), className).toMatchObject({
			ok: false,
			reason: "unknown-utility",
			offender: className,
		});
	}
	return { analysis, inspector };
}

/** The stylesheet `classNames` compile to against a migrated entry {@link expectMigrated} compiled. */
export function compiled(entry: Pick<MigratedEntry, "analysis">, classNames: readonly string[]) {
	return renderStylesheet(entry.analysis.theme, classNames);
}

/**
 * What a case says one manual step holds: text its `found` contains, its `kind`
 * where given, and text its `reason` and its `action` contain — one text, or
 * several, each of which it contains.
 */
export interface StepSaid {
	readonly found: string;
	readonly kind?: ManualStepKind;
	readonly reason?: string | readonly string[];
	readonly action?: string | readonly string[];
}

/**
 * Assert every manual step `result` lists, in order: one per entry of `steps`,
 * each as its entry says. `[]` is "nothing is left for a person to do". The
 * list is compared whole, so a failure prints the steps there were, and a step
 * no entry names fails.
 */
export function expectSteps(
	result: Pick<MigrationResult, "manual">,
	steps: readonly StepSaid[],
): void {
	expect(result.manual).toEqual(
		steps.map(({ found, kind }) =>
			expect.objectContaining({
				found: expect.stringContaining(found),
				...(kind === undefined ? {} : { kind }),
			}),
		),
	);
	steps.forEach(({ reason = [], action = [] }, i) => {
		const step = result.manual[i];
		for (const text of [reason].flat()) expect(step.reason, step.found).toContain(text);
		for (const text of [action].flat()) expect(step.action, step.found).toContain(text);
	});
}

/** Assert that every manual step says what to do: a failure names the steps that do not. */
export function expectActionable(result: Pick<MigrationResult, "manual">): void {
	expect(
		result.manual.filter((step) => step.action === undefined).map((step) => step.found),
		"every step says what to do",
	).toEqual([]);
}

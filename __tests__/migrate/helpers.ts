/**
 * What the Tailwind migration suites share.
 *
 * The bar a migrator has to clear is not "it produced a file" but "the file it
 * produced compiles, and compiles to the same thing", so a case reads what the
 * translation wrote through the real compiler, {@link expectMigrated}: clean
 * unless the case says it warns, and with the classes it resolves and refuses.
 * And a migrator that is not idempotent is one nobody dares re-run, so every
 * translation a case makes through {@link migrate} is also held to being a
 * fixed point.
 */

import { expect } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { type ClassInspector, createClassInspector } from "../../src/engine/inspector.js";
import { HEADER } from "../../src/migrate/imports.js";
import type { ManualStep } from "../../src/migrate/steps.js";
import {
	type MigrationOptions,
	type MigrationResult,
	migrateTailwindCSS,
} from "../../src/migrate/tailwind.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { PRESET } from "../helpers/preset.js";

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

/**
 * A migrated entry compiled, and an inspector over its theme. The preset import
 * is dropped, since nothing resolves it here and most cases are about what the
 * translation contributed; with `preset`, the real `rainbowindex/tailwind.css`
 * stands where the import does — what a removal is removed from.
 */
export function inspectorFor(
	css: string,
	{ preset = false }: { readonly preset?: boolean } = {},
): { inspector: ClassInspector; analysis: ReturnType<typeof analyzeProjectCSS> } {
	const analysis = analyzeProjectCSS(replacePresetImport(css, preset ? `${PRESET}\n` : ""));
	return { inspector: createClassInspector(analysis.theme), analysis };
}

/** What a case holds a migrated entry to, once it is compiled. */
export interface Migrated {
	/** Compile it with the real preset where its import stands ({@link inspectorFor}). */
	readonly preset?: boolean;
	/**
	 * That it compiles with nothing reported — the default, so a case that leaves
	 * it out still holds it. A translation expected to warn says `false`, and
	 * reads what it said off the answer.
	 */
	readonly clean?: boolean;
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
 * Assert what `css`, a migrated entry, is once compiled: clean unless
 * `clean: false`, every class in `resolves` resolving and every one in
 * `rejects` an unknown utility, each failure naming its class. Answers the
 * compile, for a case that reads more of it.
 */
export function expectMigrated(
	css: string,
	{ preset = false, clean = true, resolves = [], rejects = [] }: Migrated = {},
): ReturnType<typeof inspectorFor> {
	const compiledEntry = inspectorFor(css, { preset });
	const { inspector, analysis } = compiledEntry;
	if (clean) expect(messagesOf(analysis), "the migrated entry compiles clean").toEqual([]);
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
	return compiledEntry;
}

/**
 * Assert that a manual step names something containing `needle`, with the rest
 * of `step` (its `kind`, say) as given. A failure prints the steps there were.
 */
export function expectStep(
	result: MigrationResult,
	needle: string,
	step: Partial<ManualStep> = {},
): void {
	expect(result.manual).toContainEqual(
		expect.objectContaining({ found: expect.stringContaining(needle), ...step }),
	);
}

/** Assert that every manual step says what to do: a failure names the steps that do not. */
export function expectActionable(result: Pick<MigrationResult, "manual">): void {
	expect(
		result.manual.filter((step) => step.action === undefined).map((step) => step.found),
		"every step says what to do",
	).toEqual([]);
}

/**
 * The stylesheet `classNames` compile to against a migrated entry: the preset
 * dropped, or with `preset`, read where its import stands ({@link inspectorFor}).
 */
export function compiled(
	css: string,
	classNames: readonly string[],
	{ preset = false }: { readonly preset?: boolean } = {},
) {
	return renderStylesheet(inspectorFor(css, { preset }).analysis.theme, classNames);
}

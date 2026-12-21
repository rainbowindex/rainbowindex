/**
 * The tokens a referencing stylesheet reads, and RI-1618: a token the
 * referenced theme and the entry disagree on.
 */

import { diagnostic } from "../diagnostics.js";
import { compileCSSFunctions } from "../theme/tokens/functions.js";
import { printTokenBlock, printTokenDeclaration, type TokenDeclaration } from "../css/print.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import {
	createTokenUsage,
	recordTokenReferences,
	type TokenUsage,
	VARIABLE_REF_RE,
} from "../theme/tokens/token-refs.js";
import { DISCARD, type Report } from "../report.js";
import { layeredSections, sectionTexts } from "./layers.js";
import type { ReferencedEntry } from "./reference-theme.js";
import { closeDemand, tokenDeclarations } from "./token-layer.js";

/** What {@link generateReferencedTokens} needs beyond the theme and the text. */
interface ReferencedTokenOptions {
	/**
	 * Whether a theme stylesheet was read, so an entry declares what it writes for
	 * every project whatever it uses, and this leaves that out.
	 */
	readonly themeRead: boolean;
	/** The entry RI-1618 compares with, when the file named another stylesheet. */
	readonly entry: ReferencedEntry | null;
}

/** `:root`'s declarations under `theme` for `demand`, with the CSS functions in their values compiled. */
function declarationsUnder(
	theme: ResolvedTheme,
	demand: TokenUsage,
	report: Report,
): TokenDeclaration[] {
	return tokenDeclarations(theme, demand).map(
		([name, value]): TokenDeclaration => [name, compileCSSFunctions(value, theme, report)],
	);
}

/** Whether `css` reads any of the variables `names`. */
function readsAny(css: string, names: ReadonlyMap<string, string>): boolean {
	for (const [, name] of css.matchAll(VARIABLE_REF_RE)) {
		if (names.has(`--${name}`)) return true;
	}
	return false;
}

/**
 * The token declarations a referencing stylesheet's own rules read, or `null`
 * when it reads none the entry declares anyway.
 *
 * The entry's `:root` carries only the tokens the entry's own compile read, so a
 * colour stop or a text size that only a CSS module applies is declared nowhere,
 * and the rule the module emits reads a variable that holds nothing. So this
 * writes the tokens `css` reads, closed over what those tokens' own values read
 * ({@link closeDemand}), minus the ones the entry writes for every project
 * whatever it uses: `--spacing`, the `@fluid` bounds, the radii, the semantic
 * colours. That baseline is rendered rather than listed, so a family that stops
 * being demand-gated leaves this layer on its own.
 *
 * `:where(:root)`, not `:root`, and inside the theme's own layer when it has one:
 * a referencing compile cannot know which tokens the entry already declared,
 * because that would take the source scan it does not run, so every declaration
 * here has to lose to the entry's `:root`, a `[data-theme]` override, the app's
 * own `html {}` and another module's copy. It can only fill a hole.
 *
 * With no theme stylesheet read, nothing in the bundle declares the baseline
 * either, and subtracting it would leave the file's rules reading `--spacing`
 * from nowhere, so this emits the whole demand.
 *
 * `report` is where the CSS functions' problems and RI-1618 go.
 */
export function generateReferencedTokens(
	theme: ResolvedTheme,
	css: string,
	report: Report,
	{ themeRead, entry }: ReferencedTokenOptions,
): string | null {
	const demand = createTokenUsage();
	// `--spacing` and the poles belong to no family, so `recordTokenReferences`
	// does not see them, and with no theme read they are what has to be emitted.
	const demanded = recordTokenReferences(css, demand);
	if (!demanded && themeRead) return null;
	// The baseline's function problems are the entry's to report: repeating them
	// would multiply one problem by the number of stylesheets in the project.
	const baseline = new Map(declarationsUnder(theme, createTokenUsage(), DISCARD));
	if (!demanded && !readsAny(css, baseline)) return null;
	const missing = closeDemand(
		demand,
		(read) =>
			declarationsUnder(theme, read, report).filter(
				([name, value]) => !themeRead || baseline.get(name) !== value,
			),
		(written) => written.map(printTokenDeclaration).join("\n"),
	);
	if (missing.length === 0) return null;
	warnReferencedThemeConflicts(missing, demand, entry, report);
	const sections = layeredSections(
		{
			imports: null,
			base: [{ kind: "tokens", css: printTokenBlock(":where(:root)", missing) }],
			preflight: null,
			utilities: null,
		},
		theme.layer,
	);
	return sectionTexts(sections).join("\n\n");
}

/**
 * RI-1618: a `@reference` names a stylesheet the project's entry disagrees with,
 * on a token this file emits ({@link ReferencedEntry}). Nothing in the output
 * shows it. Only tokens both themes declare are a conflict: one the entry does
 * not have at all is the ordinary case this layer exists for.
 */
function warnReferencedThemeConflicts(
	missing: readonly TokenDeclaration[],
	demand: TokenUsage,
	entry: ReferencedEntry | null,
	report: Report,
): void {
	if (entry === null) return;
	const theirs = new Map(declarationsUnder(entry.theme, demand, DISCARD));
	for (const [name, value] of missing) {
		const other = theirs.get(name);
		if (other === undefined || other === value) continue;
		report.report(
			diagnostic(
				"RI-1618",
				`@reference "${entry.target}" gives ${name} a different value than the project's entry ${entry.path} does (\`${printTokenDeclaration([name, value])}\` here, \`${printTokenDeclaration([name, other])}\` there). This file emits its copy at zero specificity, so the entry's value is what the page renders. Point @reference at the entry, or move the token so the two agree.`,
			),
		);
	}
}

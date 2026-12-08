/**
 * Is it Tailwind, and how do we know?
 *
 * Two questions with different answers, kept apart. What the entry itself says
 * — `@import "tailwindcss"`, `@theme`, `@custom-variant` — decides whether a
 * stylesheet is one this migration reads. What the project says — a Tailwind
 * package in `package.json`, a v3 config beside it — decides nothing about a
 * stylesheet: an entry this command has already migrated sits in just such a
 * project. Both are listed in the report, entry first.
 *
 * Free of IO like the rest of the module: the CLI hands over what it read.
 */

import { atRulePrelude, atRules } from "../css/at-rules.js";
import { readImportTargets } from "../css/imports.js";
import { STYLESHEET } from "../css/lexer.js";
import { docsUrl } from "../diagnostics.js";
import { classifySpecifier } from "../directives/package-imports.js";
import type { PackageManifest } from "../json-file.js";

export interface TailwindDetection {
	/** What the entry's own text says: a Tailwind v4 entry has at least one. */
	entrySignals: string[];
	/** What the project around it says: the Tailwind packages it declares. */
	projectSignals: string[];
	/** A v3-era JS config beside it, which this migrator does not read. */
	legacyConfig: string | null;
	/** Whether the entry holds the v3 `@tailwind` directives, which v4 replaced. */
	legacyDirectives: boolean;
}

const TAILWIND_PACKAGES = [
	"tailwindcss",
	"@tailwindcss/vite",
	"@tailwindcss/postcss",
	"@tailwindcss/cli",
];
const LEGACY_CONFIG_FILES = [
	"tailwind.config.js",
	"tailwind.config.mjs",
	"tailwind.config.cjs",
	"tailwind.config.ts",
];

/** What the v3 `@tailwind` directive takes, which v4 replaced with one `@import "tailwindcss"`. */
const V3_LAYERS: ReadonlySet<string> = new Set(["base", "components", "utilities"]);

/** Each at-rule in `css`, with its prelude, outside comments and strings and at any depth. */
function atRulesOf(css: string): Array<{ readonly name: string; readonly prelude: string }> {
	const found: Array<{ name: string; prelude: string }> = [];
	atRules(
		css,
		(name, _start, afterName) => {
			found.push({ name, prelude: atRulePrelude(css, afterName).prelude });
			return undefined;
		},
		STYLESHEET,
	);
	return found;
}

/**
 * What the entry `css` says about Tailwind, and what the project around it
 * does. `files` is the names in the project root and `packageJson` its
 * manifest, as the caller read them.
 */
export function detectTailwind(options: {
	css: string;
	packageJson?: Pick<PackageManifest, "dependencies" | "devDependencies">;
	files?: readonly string[];
}): TailwindDetection {
	const rules = atRulesOf(options.css);
	const entrySignals = tailwindEntrySignals(options.css, rules);
	const deps = {
		...(options.packageJson?.dependencies ?? {}),
		...(options.packageJson?.devDependencies ?? {}),
	};
	const projectSignals = TAILWIND_PACKAGES.filter((name) => Object.hasOwn(deps, name)).map(
		(name) => `${name} in package.json`,
	);
	const legacyConfig = (options.files ?? []).find((f) => LEGACY_CONFIG_FILES.includes(f)) ?? null;
	const legacyDirectives = rules.some(
		({ name, prelude }) => name === "tailwind" && V3_LAYERS.has(prelude),
	);
	return { entrySignals, projectSignals, legacyConfig, legacyDirectives };
}

/**
 * What a stylesheet's own text `css`, whose at-rules are `rules`, says about
 * Tailwind v4, in the order the report lists it.
 */
function tailwindEntrySignals(css: string, rules: ReturnType<typeof atRulesOf>): string[] {
	const signals: string[] = [];
	const names = new Set(rules.map(({ name }) => name));
	// The package, or one of its files: `tailwindcss/theme.css` is how a
	// project leaves out the preflight.
	if (readImportTargets(css).some((target) => classifySpecifier(target) === "tailwind"))
		signals.push('@import "tailwindcss"');
	if (names.has("theme")) signals.push("@theme");
	if (names.has("custom-variant")) signals.push("@custom-variant");
	return signals;
}

/** Whether a stylesheet is a Tailwind v4 entry: what `migrate` looks for, in place of activation. */
export function isTailwindEntry(css: string): boolean {
	return tailwindEntrySignals(css, atRulesOf(css)).length > 0;
}

/**
 * What says "Tailwind v3" about an entry that says nothing about v4 — the
 * `@tailwind` directives in it, a `tailwind.config.*` beside it, or both — or
 * null when neither is there.
 */
function legacySignals({ legacyConfig, legacyDirectives }: TailwindDetection): string | null {
	const signals: string[] = [];
	if (legacyDirectives) signals.push("`@tailwind` directives");
	if (legacyConfig !== null) signals.push(`\`${legacyConfig}\``);
	return signals.length === 0 ? null : signals.join(" and ");
}

/**
 * Why the entry shown as `shown` is not one to migrate, or null when it is. The
 * file itself has to say Tailwind v4: a Tailwind package in package.json says
 * nothing about this stylesheet, and the entry `migrate` has already migrated
 * sits in just such a project — migrating it again would put the migration
 * where the original's backup is.
 *
 * A v3 entry says Tailwind loudly and says nothing this translation reads, so
 * it gets its own reason: telling someone on v3 that their file looks
 * already-migrated sends them exactly the wrong way.
 */
export function notAV4Entry(shown: string, detection: TailwindDetection): string | null {
	if (detection.entrySignals.length > 0) return null;
	const legacy = legacySignals(detection);
	return legacy === null
		? `${shown} doesn't look like a Tailwind v4 entry: it has no \`@import "tailwindcss"\`, \`@theme\` or \`@custom-variant\`. An entry this command has already migrated looks like this too.`
		: `${shown} is a Tailwind v3 entry (${legacy}). This command migrates from v4, whose theme lives in the CSS.\n` +
				"Upgrade the project to Tailwind v4 first. Tailwind v4 reads a v3 JavaScript config, so move the theme into the CSS entry under Tailwind. Then run this again.\n" +
				`See ${docsUrl("migrating")}.`;
}

/**
 * Where a directive body's reader reports, and the check every name a directive
 * gives a class answers to.
 */

import { CSS_NAME_RE } from "../css/names.js";
import { type Diagnostic, diagnostic, placedAt, type RiCode, type Span } from "../diagnostics.js";
import type { Report } from "../report.js";
import { BARE_SCALE_KEY } from "../theme/scales.js";

/**
 * What a body's keys are to its directive. `tokens`: names that land in a
 * class base — `@color { brand: … }` is `bg-brand-500`. `variants`: names
 * that land in a variant prefix — `@breakpoint { tablet: … }` is `tablet:p-1`.
 * `options`: settings that never become part of a class — `@cascade`'s
 * `order`, `@fluid`'s `min`, a `@font` face's descriptors.
 */
export type BodyKeys = "tokens" | "variants" | "options";

/**
 * Where a body reader reports what it finds wrong, the name its warnings give
 * the body, and what the body's keys are. One value rather than three
 * parameters: a name with nowhere to report is meaningless, and the resolver
 * builds it once per directive from the directive's registry row.
 */
export interface BodyReport extends Report {
	/** What a warning names the body by: `color`, or `color dark` for a variant body. */
	readonly directive: string;
	/**
	 * Required, not defaulted, so a body added without a thought here cannot be
	 * the one whose names go unchecked — which is the failure this field exists
	 * to prevent.
	 */
	readonly keys: BodyKeys;
}

/**
 * Does this name make classes no markup can ever carry?
 *
 * The markup scanner drops a candidate whose *utility half* holds an uppercase
 * letter — its filter for JavaScript identifiers (`scanner/token-grammar.ts`) — so
 * a token named `Café` yields `.bg-Café-500` and `.animate-Café`, which
 * `class="…"` can never reach. The name still works through `@a`/`@apply` and
 * inline `@source`, so the token is kept and the fact is reported (RI-1038).
 *
 * Ask it only of a name that lands in a class *base*. A variant prefix is the
 * other half of a token and the filter does not reach it: the scanner drops
 * `bg-Café-500` and keeps `Café:p-1`, so a `@breakpoint` named `Café` is
 * reachable and has nothing to report.
 *
 * {@link BARE_SCALE_KEY}, the key a scale gives the bare class, is the one name
 * in a base position that is exempt: no class carries it.
 */
function isUnscannableName(name: string): boolean {
	return name !== BARE_SCALE_KEY && /[A-Z]/.test(name);
}

/** How a site asks {@link checkName}: what it calls the name, and what the name is to a class. */
export interface NameRule {
	/** What the messages call the name: `@color entry key`, `@utility name`. */
	readonly subject: string;
	/** Whether the name lands in a class base, so the case half applies. */
	readonly classBase: boolean;
	/** What was skipped when the grammar refuses the name, for the refusal's sentence. */
	readonly dropped: string;
	/**
	 * A clause only the site's grammar adds to the refusal: a functional
	 * utility's `-*` suffix, `@fluid`'s two built-in ranges.
	 */
	readonly also?: string;
	/** The refusal's code: RI-1035, unless the docs give the site its own (`@fluid`'s RI-1027). */
	readonly code?: RiCode;
}

/**
 * Accept or refuse a name a directive gives a class, reporting what it finds:
 * the grammar (RI-1035 or the site's own code, and the name is refused) and,
 * for a name that lands in a class base, the case (RI-1038, and the name is
 * kept).
 *
 * One function, because the two are one question — can a reader of markup find
 * the class this name makes? — asked of the character set and of the case.
 * __tests__/directives/report.test.ts runs every directive that names a class
 * through both.
 *
 * The grammar is {@link CSS_NAME_RE}, the scanner's: digit-leading names
 * (`2xl`) and `--`-prefixed ones (`--corner-scale`) are in; whitespace,
 * semicolons and braces, which would emit broken CSS, are out, and so is a name
 * no reader of a class can find — `🌀` is an identifier code point to the CSS
 * tokenizer, and a class named with it is read by the markup scanner as the
 * truncated `animate-`. The same predicate is what lets every directive take
 * `café` and `ふわっ`.
 *
 * Both codes are {@link ENTRY_PRECISE}: asked under a report scoped to an
 * entry ({@link atEntry}), each spans the entry, so a `ri-disable-next-line`
 * inside a body silences the name under it and no other.
 */
export function checkName(report: Report, name: string, rule: NameRule): boolean {
	if (!CSS_NAME_RE.test(name)) {
		report.report(invalidName(rule, name));
		return false;
	}
	if (rule.classBase && isUnscannableName(name)) {
		report.report(
			diagnostic(
				"RI-1038",
				`${rule.subject} "${name}" contains uppercase letters. The markup scanner reads only lowercase classes, so no class this name makes can be written in markup. It still works through @a, @apply and inline @source. Use a lowercase name.`,
			),
		);
	}
	return true;
}

/** The one sentence a refused name is told, under RI-1035 or the site's own code. */
function invalidName(rule: NameRule, name: string): Diagnostic {
	return diagnostic(
		rule.code ?? "RI-1035",
		`Invalid ${rule.subject} "${name}". Use letters, marks, digits, hyphens and underscores, the characters the source scanner reads in a class name.${rule.also ?? ""} The ${rule.dropped} was skipped.`,
	);
}

/** The rule a key a directive body names is held to. */
function keyRule(report: BodyReport): NameRule {
	// Only a token key lands in a class base: an option names no class at all,
	// and a `@breakpoint` name is a variant, which the scanner reads whatever
	// its case.
	return {
		subject: `@${report.directive} entry key`,
		classBase: report.keys === "tokens",
		dropped: "entry",
	};
}

/**
 * The codes that point at the entry they are about, rather than at its
 * directive: the one home of that policy, which {@link atEntry} applies and
 * docs/diagnostics.md states. A `ri-disable-next-line` inside a body matches
 * one of these to the entry that follows it, and every other code to the whole
 * directive.
 *
 * Every reader reports through a report scoped to the entry it reads, so
 * which codes are precise is decided here and nowhere else — not by which
 * helper a reader happened to call.
 */
const ENTRY_PRECISE: ReadonlySet<RiCode> = new Set<RiCode>([
	"RI-1035",
	"RI-1038",
	"RI-1056",
	"RI-1121",
	"RI-1122",
	"RI-1124",
]);

/**
 * `found`, about the entry at `at`: spanning it when its code is
 * {@link ENTRY_PRECISE} and it spans nothing yet, so an entry nested in
 * another's block — a key in a `@font` slot — keeps its own span.
 */
export function aboutEntry(found: Diagnostic, at: Span | null): Diagnostic {
	return at === null || !ENTRY_PRECISE.has(found.code) ? found : placedAt(found, at);
}

/**
 * `report`, for what is said of the body's entry at `at`: the scope every
 * reader of an entry reports through. Which diagnostics span the entry is
 * {@link ENTRY_PRECISE}'s to say.
 */
export function atEntry<R extends Report>(report: R, at: Span): R {
	return { ...report, report: (found: Diagnostic) => report.report(aboutEntry(found, at)) };
}

/**
 * {@link checkName} for the key of a body's entry. `report` is the entry's
 * ({@link atEntry}), which is what the diagnostics span.
 */
export function acceptsKey(report: BodyReport, key: string): boolean {
	return checkName(report, key, keyRule(report));
}

/** The longest text a message quotes of what an entry holds before it is cut. */
const EXCERPT_LENGTH = 60;

/** `text` as a message quotes it: whole, or its first 60 characters and an ellipsis. */
export function excerpt(text: string): string {
	return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text;
}

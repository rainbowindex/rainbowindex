/**
 * Tailwind `@utility` bodies → Rainbow Index ones.
 *
 * A Tailwind v4 functional utility reads its value through `--value()` and its
 * modifier through `--modifier()`. Rainbow Index substitutes one thing,
 * `var(--value)`, and has no modifier form at all. Neither Tailwind function is
 * CSS a browser resolves, so a body carried through as written emits a
 * declaration the browser drops — silently, because the class itself resolves.
 * That is the whole reason this module exists: what can be translated is, and
 * what cannot is reported rather than shipped broken.
 *
 * The line between the two is whether the argument is a *check* or a *lookup*:
 *
 * - `--value(integer)`, `--value(length, percentage)` — a check Tailwind runs
 *   on the suffix before substituting it. Rainbow Index substitutes the suffix
 *   with no check, so dropping the argument only widens what the class accepts:
 *   `var(--value)`.
 * - `--value(--tab-size-*)` — a lookup in a theme namespace. The suffix names a
 *   token, and the value is the token's. Substituting the suffix would emit the
 *   name.
 * - `--value([length])` — a check that *also* restricts the class to an
 *   arbitrary value. Dropping it changes which classes exist.
 * - `--value('flex', 'grid')` — a fixed list of literal suffixes.
 * - `--modifier(…)` — the `/…` part of the class, which a Rainbow Index custom
 *   utility never sees.
 *
 * The last four are reported. Rewriting them would be guessing, and the engine
 * warns `[RI-1051]` if one reaches a build, so nothing is lost quietly either
 * way.
 */

import { isQuoteCode } from "../chars.js";
import { balancedCalls, type Call, rewriteCalls } from "../css/calls.js";
import { STYLESHEET } from "../css/lexer.js";
import { commaList } from "../css/top-level.js";
import {
	TAILWIND_MODIFIER as MODIFIER,
	TAILWIND_VALUE as VALUE,
	VALUE_PLACEHOLDER,
} from "../vocabulary/utility-value.js";
import type { MigrationModel, Reading, Splice, Statement, StepOutput } from "./model.js";
import { splice } from "./statements.js";
import { type ManualStep, manualStep } from "./steps.js";
import { namespacePrefix } from "./theme.js";
import { spacingSteps } from "../theme/tokens/names.js";
import { arbitraryOpener } from "../vocabulary/grammar.js";

/**
 * The CSS data types Tailwind validates a suffix against, from its own table
 * (`packages/tailwindcss/src/utils/infer-data-type.ts` in v4.3.3).
 *
 * A bare word in `--value()` is one of these: a literal is quoted, a namespace
 * starts with `--`, and an arbitrary-only form is bracketed. An unknown bare
 * word is therefore a Tailwind release this list has not caught up with, and it
 * is reported rather than rewritten — the conservative direction.
 */
const DATA_TYPES: ReadonlySet<string> = new Set([
	"absolute-size",
	"angle",
	"bg-size",
	"color",
	"family-name",
	"generic-name",
	"image",
	"integer",
	"length",
	"line-width",
	"number",
	"percentage",
	"position",
	"ratio",
	"relative-size",
	"url",
	"vector",
]);

/**
 * Every `--value(…)` and `--modifier(…)` in `text`, in source order.
 *
 * Read as the compiler reads a call (css/calls.ts), so one inside a string or
 * a comment is content rather than code: `content: "--value(integer)"` spells a
 * function and is not one, and rewriting it would change what the element
 * renders. A call nested inside another is part of its argument — not a shape
 * Tailwind produces, and reading one twice would report it twice — and a call
 * whose parenthesis never closes stops the read: the directive parser already
 * reports an unbalanced body, and a half-read call is not something to rewrite.
 */
function tailwindCalls(text: string): Call[] {
	return balancedCalls(text, [VALUE, MODIFIER], STYLESHEET);
}

/**
 * One argument of `--value(…)`, read once for every question asked of it: a
 * data type ({@link DATA_TYPES}), a namespace lookup (`--tab-size-*`, its
 * prefix `--tab-size-`), an arbitrary-only form (`[integer]`), a quoted
 * literal, or a word this list has not caught up with.
 */
type ValueArg =
	| { readonly kind: "type" | "bracketed" | "literal" | "unknown"; readonly text: string }
	| { readonly kind: "namespace"; readonly text: string; readonly prefix: string };

function valueArg(text: string): ValueArg {
	const prefix = namespacePrefix(text);
	if (prefix !== null) return { kind: "namespace", text, prefix };
	if (DATA_TYPES.has(text)) return { kind: "type", text };
	if (arbitraryOpener(text) === "[") return { kind: "bracketed", text };
	if (isQuoteCode(text.charCodeAt(0))) return { kind: "literal", text };
	return { kind: "unknown", text };
}

/** `--value(a, b)`'s arguments, each read ({@link valueArg}), at the top level only: a comma in a string or inside brackets is the argument's. */
function valueArgs(inner: string): ValueArg[] {
	return commaList(inner, STYLESHEET).map(valueArg);
}

/** Why one call has no translation, as the report puts it. */
function step(
	call: Call,
	args: readonly ValueArg[],
	text: string,
	name: string,
	tokens: readonly string[],
): ManualStep {
	const found = `${text.slice(call.start, call.end)} in @utility ${name}`;
	if (call.name === MODIFIER) return manualStep("utility/modifier", found);
	const stem = name.replace(/-\*$/, "");
	const lookup = args.find((arg) => arg.kind === "namespace");
	if (lookup !== undefined) {
		return manualStep(
			"utility/lookup",
			found,
			lookup.text,
			stem,
			lookup.prefix.slice(0, -1),
			tokens,
		);
	}
	if (args.some(({ kind }) => kind === "bracketed")) {
		return manualStep("utility/bracketed-type", found, VALUE_PLACEHOLDER, name);
	}
	const literals = args.filter(({ kind }) => kind === "literal").map(({ text }) => text);
	if (literals.length > 0) return manualStep("utility/literals", found, stem, literals);
	return manualStep("utility/unknown-type", found, call.inner, VALUE_PLACEHOLDER);
}

/**
 * `--spacing(var(--value))` → `calc(var(--value) * var(--spacing))`.
 *
 * Tailwind's `--spacing()` and this project's take the same argument and mean
 * the same thing, with one difference: here it is compiled at build time, so it
 * takes a literal number and nothing else (`[RI-2005]`). A substituted suffix is
 * not a literal, and the multiplication the function stands for is — which is
 * what RI-2005's own message says to write. Only a call the substitution reached
 * is rewritten; a `--spacing(4)` was already right.
 */
function rewriteSpacing(text: string): string {
	return rewriteCalls(
		text,
		"--spacing",
		({ inner }) => (inner.includes(VALUE_PLACEHOLDER) ? spacingSteps(inner) : null),
		STYLESHEET,
	);
}

/**
 * Keep one `@utility` for {@link settleUtilities}. Only the form Tailwind writes:
 * a body with no name is Rainbow Index's own `@utility { name { … } }` group,
 * which a Tailwind entry never holds; it is carried through as written, and
 * `[RI-1051]` still reports a Tailwind function inside one.
 */
export function readUtility(reading: Reading, { rule }: Statement): void {
	if (rule.body !== null && rule.prelude !== "") reading.utilities.push(rule);
}

/** The namespace prefixes the calls of a body look up: `--tab-size-`. */
function lookedUpNamespaces(calls: readonly Call[]): Set<string> {
	const prefixes = new Set<string>();
	for (const call of calls) {
		if (call.name !== VALUE) continue;
		for (const arg of valueArgs(call.inner)) {
			if (arg.kind === "namespace") prefixes.add(arg.prefix);
		}
	}
	return prefixes;
}

/**
 * Translate every `@utility` at-rule of `read`, once the theme is read: what the
 * report can say about a lookup is where those tokens went. The whole at-rule,
 * prelude and body, is what is spliced back in, and neither function can appear
 * in a prelude. `tokens` are the file's own custom properties in the namespaces
 * a call looks up, which is what the report can say about where those values went.
 */
export function settleUtilities({ input, theme, utilities }: MigrationModel): StepOutput {
	const splices: Splice[] = [];
	const steps: ManualStep[] = [];
	for (const rule of utilities) {
		const text = input.slice(rule.start, rule.end);
		const calls = tailwindCalls(text);
		const tokens = [...lookedUpNamespaces(calls)].flatMap((prefix) =>
			[...theme.root.keys()].filter((key) => key.startsWith(prefix)),
		);
		const rewrites: Splice[] = [];
		for (const call of calls) {
			const args = valueArgs(call.inner);
			const translatable =
				call.name === VALUE && args.length > 0 && args.every(({ kind }) => kind === "type");
			if (translatable)
				rewrites.push({ start: call.start, end: call.end, text: VALUE_PLACEHOLDER });
			else steps.push(step(call, args, text, rule.prelude, tokens));
		}
		if (rewrites.length === 0) continue;
		splices.push({
			start: rule.start,
			end: rule.end,
			text: rewriteSpacing(splice(text, rewrites)),
		});
	}
	return { splices, steps };
}

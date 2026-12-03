/**
 * `@animate`: named animations, each an entry holding its shorthand and its
 * keyframes.
 *
 * ```
 * spin {
 *   animation: 1s linear infinite;
 *   @keyframes spin { to { transform: rotate(360deg); } }
 * }
 * ```
 *
 * An animation entry and a custom utility block are the same shape — a
 * colon-less `name { … }` — and `@animate` takes both. The keyframes are what
 * tell them apart, and that rule is `@animate`'s alone: its registry row hands
 * {@link claimsAnimationBlock} to the utility-block extractor, which leaves an
 * animation where this parser reads it and lifts everything else out.
 */

import {
	CC_BRACE_OPEN,
	CC_SEMICOLON,
	CSS_WHITESPACE_CHARS,
	CSS_WHITESPACE_CLASS,
	isCSSWhitespace,
	skipWhile,
	trimCSSWhitespace,
} from "../chars.js";
import { wholeCall } from "../css/calls.js";
import { keyword } from "../css/keywords.js";
import { closingBrace, preludeEnd, stopsAt, VALUE_TEXT, walk } from "../css/lexer.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { startsWithNumber } from "../css/numbers.js";
import { topLevelCSSWords } from "../css/top-level.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import type { AnimationDefinition } from "../theme/resolved-theme.js";
import { nestedBodyPolicy, wellFormed } from "./entries/policy.js";
import { type BodyEntry, NESTED_ENTRIES, scanEntries } from "./entries/scan.js";
import { removedAnimateDeclaration } from "./removed.js";
import { acceptsKey, atEntry, type BodyReport } from "./report.js";

/**
 * The words the `animation` shorthand reads as something other than a name:
 * easing, iteration count, direction, fill mode, play state, and Level 2's
 * `auto` duration. Any other word that is not a number is a name.
 */
const ANIMATION_KEYWORDS: ReadonlySet<string> = new Set([
	"linear",
	"ease",
	"ease-in",
	"ease-out",
	"ease-in-out",
	"step-start",
	"step-end",
	"infinite",
	"normal",
	"reverse",
	"alternate",
	"alternate-reverse",
	"none",
	"forwards",
	"backwards",
	"both",
	"running",
	"paused",
	"auto",
]);

/** What {@link ownKeyframes} reads: a block's `{`, and an at-rule's `@`. */
const KEYFRAMES_AT = { ...VALUE_TEXT, stops: stopsAt("{@") };

/** A character that would continue an at-rule's name: `@keyframes-x` is another at-rule. */
const NAME_CHAR_RE = new RegExp(CSS_NAME_CLASS, "u");

/** An `animation` (or `animation-name`) declaration at any depth in a block, in any case. */
const ANIMATION_DECL_RE = new RegExp(
	`(^|[;{${CSS_WHITESPACE_CHARS}])animation(?:-name)?${CSS_WHITESPACE_CLASS}*:`,
	"i",
);

const KEYFRAMES = "@keyframes";

/** Whether a full `@keyframes` at-rule name, not a prefix of a longer one, starts at `i`. */
function keyframesAt(body: string, i: number): boolean {
	if (keyword(body.slice(i, i + KEYFRAMES.length)) !== KEYFRAMES) return false;
	const after = body[i + KEYFRAMES.length];
	return after === undefined || !NAME_CHAR_RE.test(after);
}

/** One `@keyframes` an entry holds: its prelude, and its body, or null for one with none. */
interface OwnKeyframes {
	readonly prelude: string;
	readonly body: string | null;
	readonly start: number;
	readonly end: number;
}

/**
 * The `@keyframes` a block holds of its own, in source order, and the block
 * with them taken out.
 *
 * The answer to "which keyframes are this entry's", which both sides ask:
 * {@link claimsAnimationBlock} whether there are any — the one thing that tells
 * an `@animate` entry from a utility block — and {@link parseNestedAnimation}
 * which they are. Only the block's own at-rules count, because a `@keyframes`
 * inside a nested block or a string is not this block's. A walk that steps over
 * each block whole, because `scanAtRules` reads into a plain rule's body.
 */
function ownKeyframes(block: string): { rules: OwnKeyframes[]; rest: string } {
	const rules: OwnKeyframes[] = [];
	walk(
		block,
		0,
		(code, i) => {
			if (code === CC_BRACE_OPEN) {
				// A block that never closes holds the rest of the body.
				const close = closingBrace(block, i, VALUE_TEXT);
				return close === -1 ? block.length : close + 1;
			}
			if (!keyframesAt(block, i)) return undefined;
			const nameEnd = i + KEYFRAMES.length;
			const stop = preludeEnd(block, nameEnd, VALUE_TEXT);
			const prelude = trimCSSWhitespace(block.slice(nameEnd, stop === -1 ? block.length : stop));
			if (stop === -1) {
				// A name the text ends after: keyframes with no body.
				rules.push({ prelude, body: null, start: i, end: block.length });
				return block.length;
			}
			if (block.charCodeAt(stop) !== CC_BRACE_OPEN) {
				// A statement, `@keyframes spin;`, which a `;` ends and a `}` stops.
				const end = block.charCodeAt(stop) === CC_SEMICOLON ? stop + 1 : stop;
				rules.push({ prelude, body: null, start: i, end });
				return end;
			}
			const close = closingBrace(block, stop, VALUE_TEXT);
			const end = close === -1 ? block.length : close + 1;
			rules.push({
				prelude,
				body: close === -1 ? null : block.slice(stop + 1, close),
				start: i,
				end,
			});
			return end;
		},
		KEYFRAMES_AT,
	);
	let rest = "";
	let at = 0;
	for (const rule of rules) {
		rest += block.slice(at, rule.start);
		at = rule.end;
	}
	return { rules, rest: rest + block.slice(at) };
}

/**
 * Whether a colon-less `name { … }` block in `@animate` is an animation entry
 * — it holds keyframes — rather than a custom utility named `animate-<name>`.
 *
 * The near miss the shared shape makes possible is reported here: an
 * `animation:` and no keyframes reads as a perfectly good custom utility,
 * validates clean, and animates nothing, because the keyframes it names do not
 * exist.
 */
export function claimsAnimationBlock(name: string, block: string, report: Report): boolean {
	if (ownKeyframes(block).rules.length > 0) return true;
	if (ANIMATION_DECL_RE.test(block)) {
		report.report(
			diagnostic(
				"RI-1047",
				`@animate entry "${name}" sets \`animation\` but has no @keyframes block, so it was read as a custom utility named "animate-${name}" and the animation it names is never defined. Add \`@keyframes … { … }\` inside the entry, or move the block out of @animate if a utility was intended.`,
			),
		);
	}
	return false;
}

/**
 * Read an `@animate` body's entries into the animations they define. The
 * registry row's reader: the utility blocks are already lifted out, so
 * anything colon-less that still has a block is an animation, and the
 * removals are the resolver's, which merges what this returns.
 */
export function readAnimateBody(
	entries: Iterable<BodyEntry>,
	report: BodyReport,
): Record<string, AnimationDefinition> {
	const animations: Record<string, AnimationDefinition> = {};

	// A declaration is the removed `name: shorthand;`, whose block never closing
	// changes nothing about what it is.
	for (const entry of wellFormed(entries, nestedBodyPolicy(report), report)) {
		const about = atEntry(report, entry.at);
		if (entry.kind === "declaration") {
			if (acceptsKey(about, entry.key)) about.report(removedAnimateDeclaration(entry.key));
			continue;
		}
		// An animation name reaches markup as `animate-<name>`, so a name the source
		// scanner cannot read back is a token nothing can ever use.
		if (!acceptsKey(about, entry.name)) continue;
		const parsed = parseNestedAnimation(entry.name, entry.block, about);
		if (parsed !== null) animations[entry.name] = parsed;
	}

	// The emitted rule is `animation: var(--animate-<name>)`, and the token is
	// the shorthand — so it has to name the entry, or the keyframes never run.
	// A shorthand that names no animation can only mean this one, so it gets
	// the entry's name. One that names another animation is a mistake — a
	// typo, most often — and it is reported, not guessed at.
	for (const [name, definition] of Object.entries(animations)) {
		const words = shorthandWords(definition.shorthand);
		if (words.includes(name)) continue;
		const other = words.find(
			(word) => !ANIMATION_KEYWORDS.has(keyword(word)) && !startsWithNumber(word),
		);
		if (other === undefined) {
			definition.shorthand = `${name} ${definition.shorthand}`;
			continue;
		}
		report.report(
			diagnostic(
				"RI-1049",
				`@animate entry "${name}" has the shorthand "${definition.shorthand}", which names "${other}" rather than "${name}", so \`animate-${name}\` never runs this entry's keyframes. Write "${name}" in its place, or leave the name out.`,
			),
		);
	}

	return animations;
}

/**
 * Read one canonical `@animate` entry: `name { animation: …; @keyframes … }`.
 *
 * Returns null — with a warning — when the block is not an animation after
 * all. `name` has already been held to the name rules by the sole caller,
 * which reports the names it rejects rather than dropping them.
 */
function parseNestedAnimation(
	name: string,
	block: string,
	report: BodyReport,
): AnimationDefinition | null {
	// The entry's own keyframes at-rule, lifted out — the last one with a body —
	// and what remains is the entry's own declarations.
	const { rules, rest } = ownKeyframes(block);
	let keyframes: string | null = null;
	let keyframesName: string | null = null;
	for (const rule of rules) {
		if (rule.body === null) continue;
		keyframes = trimCSSWhitespace(rule.body);
		keyframesName = rule.prelude;
	}

	// The entry's own `animation`. A key it does not know is not this directive's
	// to report.
	let shorthand = "";
	for (const entry of scanEntries(rest, NESTED_ENTRIES)) {
		if (entry.kind === "declaration" && keyword(entry.key) === "animation") shorthand = entry.value;
	}

	if (keyframes === null) {
		report.report(
			diagnostic(
				"RI-1047",
				`@animate entry "${name}" has no @keyframes block, so it defines no animation. Add \`@keyframes ${name} { … }\` inside it. If a custom utility was intended, move the block out of @animate.`,
			),
		);
		return null;
	}
	if (shorthand === "") {
		report.report(
			diagnostic(
				"RI-1047",
				`@animate entry "${name}" has @keyframes but no \`animation:\` declaration, so nothing says how to run them. Add \`animation: <duration> <timing> <iteration>;\`.`,
			),
		);
		return null;
	}
	// A `@keyframes` with no name means this entry's — the emitted keyframes are
	// named after the entry either way — so the animation stands. But Biome's
	// CSS parser stops on it, so Biome cannot format or lint the file.
	if (keyframesName === "") {
		report.report(
			diagnostic(
				"RI-1050",
				`@animate entry "${name}" has a \`@keyframes\` with no name. It still compiles, but Biome can't parse the file. Write \`@keyframes ${name}\`.`,
			),
		);
	}
	// The emitted `@keyframes` is named after the *entry*, so a block that names
	// them anything else says one thing and compiles another.
	if (keyframesName !== null && keyframesName !== "" && keyframesName !== name) {
		report.report(
			diagnostic(
				"RI-1048",
				`@animate entry "${name}" holds \`@keyframes ${keyframesName}\`, but the emitted keyframes are named after the entry, so "${keyframesName}" would never exist. Rename one of them to match. To reuse another entry's keyframes, name them here too.`,
			),
		);
		return null;
	}
	// Whether the shorthand names the entry is settled in readAnimateBody.
	return { shorthand, keyframes: normalizeKeyframes(keyframes) };
}

/** How {@link shorthandWords} cuts: at the comma between layers too. */
const LAYER_WORDS = { separators: "," };

/**
 * The words of an `animation` value, calls left out: nothing inside `var()`,
 * `cubic-bezier()` or `steps()` is a name, and their arguments would
 * otherwise read as one. The value's top-level words, cut at the comma
 * between layers too (css/top-level.ts), so a call is one word, and dropped whole.
 */
function shorthandWords(shorthand: string): string[] {
	return topLevelCSSWords(shorthand, LAYER_WORDS).filter((word) => wholeCall(word) === null);
}

/**
 * Strip the source's own indentation off a keyframes body.
 *
 * The body is emitted verbatim inside `@keyframes`, so without this the
 * emitted stylesheet's indentation depends on how deeply the *source* nested
 * the block. The first line is already trimmed by the scanner, so the common
 * indent is measured over the rest.
 */
function normalizeKeyframes(body: string): string {
	const lines = body.split("\n");
	if (lines.length < 2) return body;
	let common = Number.POSITIVE_INFINITY;
	for (const line of lines.slice(1)) {
		const indent = skipWhile(line, 0, isCSSWhitespace);
		if (indent < line.length) common = Math.min(common, indent);
	}
	if (!Number.isFinite(common) || common === 0) return body;
	return [lines[0], ...lines.slice(1).map((line) => line.slice(common))].join("\n");
}

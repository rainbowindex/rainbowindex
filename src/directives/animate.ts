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
	asciiLowercase,
	CC_BRACE_OPEN,
	CC_SEMICOLON,
	isCSSWhitespace,
	skipWhile,
} from "../chars.js";
import {
	CSS_WHITESPACE_CHARS,
	CSS_WHITESPACE_CLASS,
	trimCSSWhitespace,
} from "../css/whitespace.js";
import { wholeCall } from "../css/calls.js";
import { blankCommentsAndStrings } from "../css/comments.js";
import {
	closingBrace,
	DIRECTIVE_TEXT,
	preludeEnd,
	stopsAt,
	VALUE_TEXT,
	walk,
} from "../css/lexer.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { startsWithNumber } from "../css/numbers.js";
import { topLevelCSSWords } from "../css/top-level.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import { spliceSpans } from "../text.js";
import type { AnimationDefinition } from "../theme/resolved-theme.js";
import { namedEntries, nestedBodyPolicy } from "./entries/policy.js";
import { type BodyEntry, NESTED_ENTRIES, scanEntries } from "./entries/scan.js";
import { removedAnimateDeclaration } from "./removed.js";
import type { BodyReport } from "./report.js";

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
const KEYFRAMES_AT = { stops: stopsAt("{@") };

/** A character that would continue an at-rule's name: `@keyframes-x` is another at-rule. */
const NAME_CHAR_RE = new RegExp(CSS_NAME_CLASS, "u");

/**
 * An `animation` (or `animation-name`) declaration at any depth in a block, in
 * any case. Asked of the block with its comments and strings blanked
 * ({@link setsAnimation}), so one in either is none.
 *
 * Deliberately wider than the entry's own shorthand, which {@link parseNestedAnimation}
 * reads from the block's top-level entries alone: this asks whether the author
 * meant an animation at all — under `&:hover` or through `animation-name`
 * included — to warn that a block with no keyframes animates nothing.
 */
const ANIMATION_DECL_RE = new RegExp(
	`(^|[;{${CSS_WHITESPACE_CHARS}])animation(?:-name)?${CSS_WHITESPACE_CLASS}*:`,
	"i",
);

/** Whether `block` declares an animation anywhere, as {@link ANIMATION_DECL_RE} reads one. */
function setsAnimation(block: string): boolean {
	return ANIMATION_DECL_RE.test(blankCommentsAndStrings(block, DIRECTIVE_TEXT));
}

const KEYFRAMES = "@keyframes";

/** Whether a full `@keyframes` at-rule name, not a prefix of a longer one, starts at `i`. */
function keyframesAt(body: string, i: number): boolean {
	if (asciiLowercase(body.slice(i, i + KEYFRAMES.length)) !== KEYFRAMES) return false;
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
		VALUE_TEXT,
		KEYFRAMES_AT,
	);
	return {
		rules,
		rest: spliceSpans(
			block,
			rules.map(({ start, end }) => ({ start, end, text: "" })),
		),
	};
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
	if (setsAnimation(block)) {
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
 * An animation entry, read: its definition, and what is said once the body is
 * read if its shorthand names another animation ({@link settleShorthand}).
 */
interface ReadAnimation {
	readonly definition: AnimationDefinition;
	readonly misnamed?: Diagnostic;
}

/**
 * Read an `@animate` body's entries into the animations they define. The
 * registry row's reader: the utility blocks are already lifted out, so
 * anything colon-less that still has a block is an animation, and the
 * removals are the resolver's, which merges what this returns.
 *
 * An animation name reaches markup as `animate-<name>`, so a name the source
 * scanner cannot read back is a token nothing can ever use: every entry's name
 * is checked before it is read. A shorthand that names another animation is
 * said of once the body is read, for the definition that stands.
 */
export function readAnimateBody(
	entries: Iterable<BodyEntry>,
	report: BodyReport,
): Record<string, AnimationDefinition> {
	const animations: Record<string, ReadAnimation> = {};
	// A declaration is the removed `name: shorthand;`, whose block never closing
	// changes nothing about what it is.
	for (const { entry, name, about } of namedEntries(entries, nestedBodyPolicy(report), report)) {
		if (entry.kind === "declaration") {
			about.report(removedAnimateDeclaration(name));
			continue;
		}
		const read = parseNestedAnimation(name, entry.block, about);
		if (read !== null) animations[name] = read;
	}
	const definitions: Record<string, AnimationDefinition> = {};
	for (const [name, { definition, misnamed }] of Object.entries(animations)) {
		if (misnamed !== undefined) report.report(misnamed);
		definitions[name] = definition;
	}
	return definitions;
}

/**
 * The shorthand an entry's animation runs by. The emitted rule is
 * `animation: var(--animate-<name>)`, and the token is the shorthand — so it
 * has to name the entry, or the keyframes never run. A shorthand that names no
 * animation can only mean this one, so it gets the entry's name. One that
 * names another animation is a mistake — a typo, most often — and it is
 * reported (RI-1049), not guessed at.
 */
function settleShorthand(name: string, shorthand: string): string | Diagnostic {
	const words = shorthandWords(shorthand);
	if (words.includes(name)) return shorthand;
	const other = words.find(
		(word) => !ANIMATION_KEYWORDS.has(asciiLowercase(word)) && !startsWithNumber(word),
	);
	if (other === undefined) return `${name} ${shorthand}`;
	return diagnostic(
		"RI-1049",
		`@animate entry "${name}" has the shorthand "${shorthand}", which names "${other}" rather than "${name}", so \`animate-${name}\` never runs this entry's keyframes. Write "${name}" in its place, or leave the name out.`,
	);
}

/**
 * Read one canonical `@animate` entry: `name { animation: …; @keyframes … }`.
 *
 * Returns null — with a warning — when the block is not an animation after
 * all. `name` has already been held to the name rules.
 */
function parseNestedAnimation(
	name: string,
	block: string,
	report: BodyReport,
): ReadAnimation | null {
	// The entry's own keyframes at-rule, lifted out — the last one with a body —
	// and what remains is the entry's own declarations.
	const { rules, rest } = ownKeyframes(block);
	let own: { readonly prelude: string; readonly body: string } | undefined;
	for (const { prelude, body } of rules) if (body !== null) own = { prelude, body };

	// The entry's own `animation`. A key it does not know is not this directive's
	// to report.
	let shorthand = "";
	for (const entry of scanEntries(rest, NESTED_ENTRIES)) {
		if (entry.kind === "declaration" && asciiLowercase(entry.key) === "animation")
			shorthand = entry.value;
	}

	if (own === undefined) {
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
	const { prelude, body } = own;
	// A `@keyframes` with no name means this entry's — the emitted keyframes are
	// named after the entry either way — so the animation stands. But Biome's
	// CSS parser stops on it, so Biome cannot format or lint the file.
	if (prelude === "") {
		report.report(
			diagnostic(
				"RI-1050",
				`@animate entry "${name}" has a \`@keyframes\` with no name. It still compiles, but Biome can't parse the file. Write \`@keyframes ${name}\`.`,
			),
		);
	}
	// The emitted `@keyframes` is named after the *entry*, so a block that names
	// them anything else says one thing and compiles another.
	if (prelude !== "" && prelude !== name) {
		report.report(
			diagnostic(
				"RI-1048",
				`@animate entry "${name}" holds \`@keyframes ${prelude}\`, but the emitted keyframes are named after the entry, so "${prelude}" would never exist. Rename one of them to match. To reuse another entry's keyframes, name them here too.`,
			),
		);
		return null;
	}
	const keyframes = normalizeKeyframes(trimCSSWhitespace(body));
	const settled = settleShorthand(name, shorthand);
	return typeof settled === "string"
		? { definition: { shorthand: settled, keyframes } }
		: { definition: { shorthand, keyframes }, misnamed: settled };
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

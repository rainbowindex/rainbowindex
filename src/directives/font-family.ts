/**
 * A `@font` slot's family: the stack it names, where it loads from, and the
 * trust boundary every family and every emitted value passes.
 *
 * A family is emitted verbatim into a `--font-<slot>` variable and a
 * `@font-face`, so a name that could leave its declaration — a `}`, an
 * unbalanced quote, a control character — is the one CSS-injection route the
 * directive grammar has, and it is closed here, once, for the family, its
 * fallbacks, and the slot options that are emitted as written.
 */

import { asciiLowercase } from "../chars.js";
import { CSS_WHITESPACE_CLASS, oneLine, trimCSSWhitespace } from "../css/whitespace.js";
import { wholeCall } from "../css/calls.js";
import { unquote } from "../css/escape.js";
import { firstStop, VALUE_TEXT } from "../css/lexer.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { splitTopLevel, topLevelCSSWordSpans } from "../css/top-level.js";
import { type Diagnostic, diagnostic, type Span } from "../diagnostics.js";
import { SAFE_FONT_FAMILY_CHARS, SAFE_FONT_FAMILY_RE } from "../fonts/model.js";
import type { Report } from "../report.js";

/** Strips characters outside the shared font-family trust boundary
 *  (defense-in-depth against CSS injection). */
const UNSAFE_FONT_FAMILY_CHARS_RE = new RegExp(`[^${SAFE_FONT_FAMILY_CHARS}]`, "g");

/** Strip characters disallowed in a font family name (defense-in-depth against CSS injection). */
function sanitizeFamily(family: string): string {
	return family.replace(UNSAFE_FONT_FAMILY_CHARS_RE, "");
}

/**
 * The argument each reference function takes, by the function's name: a name
 * — a custom property's for `var()`, an environment value's for `env()` — and
 * an optional fallback that cannot carry `;`, `{`, `}`, `@` or an escape.
 */
const REFERENCE_ARGUMENTS: ReadonlyMap<string, RegExp> = new Map([
	[
		"var",
		new RegExp(String.raw`^--${CSS_NAME_CLASS}+${CSS_WHITESPACE_CLASS}*(?:,[^;{}@\\]*)?$`, "u"),
	],
	[
		"env",
		new RegExp(
			String.raw`^(?:--)?\p{L}${CSS_NAME_CLASS}*${CSS_WHITESPACE_CLASS}*(?:,[^;{}@\\]*)?$`,
			"u",
		),
	],
]);

/**
 * A family that names a custom property or an environment value instead of a
 * font: `var(--font-geist-sans)`, `env(--brand-font, sans-serif)`.
 *
 * This is what create-next-app's Tailwind entry holds (`--font-sans:
 * var(--font-geist-sans)`), and a framework that injects a font through a
 * variable is the ordinary case, not an exotic one. The family characters the
 * grammar otherwise allows cannot spell it, so it is read here as its own shape
 * and emitted verbatim; sanitizing it produced the family `var--font-geist-sans`,
 * which nobody has.
 *
 * The reference is bounded rather than trusted: the family is one `var()` or
 * `env()` call (css/calls.ts) — so nothing follows the `)` that closes it —
 * whose argument is a name and an optional fallback that cannot carry `;`,
 * `{`, `}` or `@`, and {@link isUnsafeCSSValue} over the whole of it for the
 * quote and control-character cases. That is the same trust boundary the
 * character set enforces — a value that cannot leave its declaration — stated
 * for a shape rather than for a charset.
 *
 * The call's name is read in any case, because CSS function names are:
 * `VAR(--X)` is the same reference as `var(--x)`, and reading it as a name
 * instead sanitized it to the family `VAR--X`. The variable's name is any CSS
 * name ({@link CSS_NAME_CLASS}), so `var(--font-café)` is the variable it
 * names; none of its characters can end the declaration.
 */
function isFamilyReference(family: string): boolean {
	const call = wholeCall(family);
	const argument = call === null ? undefined : REFERENCE_ARGUMENTS.get(call.name);
	if (call === null || argument === undefined) return false;
	return argument.test(call.inner) && !family.includes("/*") && !isUnsafeCSSValue(family);
}

/**
 * The RI-1217 text for a family name the trust boundary changed.
 *
 * One sentence for the slot's own family and for a fallback entry, because it is
 * one failure: a name the author can read in their own file is shipped as a
 * family nobody has. `part` says which half of the stack it was in, so the
 * reader knows where to look.
 */
function familySanitizedWarning(
	slot: string,
	part: "family" | "fallback",
	family: string,
	sanitized: string,
): Diagnostic {
	return diagnostic(
		"RI-1217",
		`@font slot "${slot}" ${part} "${family}" holds characters a family name can't: it was reduced to "${sanitized}", which probably isn't a font you have. Family names take letters, digits, spaces, \`.\`, \`_\` and \`-\`; a variable is written \`var(--my-font)\`.`,
	);
}

/**
 * One family name through the trust boundary, the defense against CSS
 * injection (`"Inter};.foo{color:red"`): the name as written while it holds
 * only what a family name can, else what is left of it, reported with RI-1217.
 * `part` says which half of the stack it was, the slot's own family or a
 * fallback, so the report points at it. An empty answer is a name the
 * boundary left nothing of.
 *
 * Every family of a stack goes through here, the slot's own and each fallback,
 * because a silently rewritten fallback is the same defect as a silently
 * rewritten family: `sans: Inter, url(evil.woff2)` shipped the family
 * `"urlevil.woff2"`, and `Inter, My Font!!` the family `My Font`, with nothing
 * said.
 */
function familyThroughBoundary(
	family: string,
	slot: string,
	part: "family" | "fallback",
	report: Report,
): string {
	if (SAFE_FONT_FAMILY_RE.test(family)) return family;
	const sanitized = trimCSSWhitespace(sanitizeFamily(family));
	if (sanitized !== "") {
		report.report(familySanitizedWarning(slot, part, family, sanitized));
		return sanitized;
	}
	report.report(
		diagnostic(
			"RI-1217",
			part === "family"
				? `@font slot "${slot}" has no font family, so the slot emits an empty font variable. Name a family.`
				: `@font slot "${slot}" fallback "${family}" holds nothing a family name can. It was dropped from the stack.`,
		),
	);
	return "";
}

/** The fallback stack through the trust boundary, an entry left empty dropped from it. */
function sanitizeFallbacks(parts: readonly string[], slot: string, report: Report): string[] {
	// Nothing between two commas is nothing the author named.
	return parts
		.filter((part) => part !== "")
		.map((part) => familyThroughBoundary(part, slot, "fallback", report))
		.filter((family) => family !== "");
}

/** True when a value would break out of its emitted CSS declaration: a `}`
 *  outside quotes, an unbalanced quote, or a control character. Content inside
 *  balanced quotes is inert in the emitted CSS string. */
export function isUnsafeCSSValue(value: string): boolean {
	if (value.includes("\0")) return true;
	let unbalanced = false;
	const brace = firstStop(value, 0, "}", VALUE_TEXT, undefined, {
		string: (_start, _end, closed) => {
			unbalanced ||= !closed;
		},
	});
	return brace !== -1 || unbalanced;
}

// ---------------------------------------------------------------------------
// The family — `system` | `<family>[, <fallback>…]`, and where it loads from
// ---------------------------------------------------------------------------

/**
 * A slot's family as its declaration states it, by what loads it: the system
 * stack; a family read from a variable (`var(--font-geist)`), which nothing in
 * this build loads — `google` says whether `from: google` was written anyway;
 * a family Google loads; a stack of names, which the slot's faces load if it
 * has any; or a family the trust boundary reduced ({@link familyThroughBoundary}),
 * which loads nothing, since what it names is not what was written. Every
 * name here is past the boundary.
 */
export type Preamble =
	| { readonly kind: "system" }
	| {
			readonly kind: "reference";
			readonly family: string;
			readonly fallback: readonly string[];
			readonly google: boolean;
	  }
	| {
			readonly kind: "google" | "stack" | "sanitised";
			readonly family: string;
			readonly fallback: readonly string[];
	  };

/**
 * Where the `from` that ends a declaration's family stands: the last top-level
 * word `from` (css/top-level.ts), in any case as CSS reads a keyword, with a
 * word before it and one after it, or null.
 * A `from` inside a string or a call is the family's — `var(--f, Some from
 * Thing)` names no source.
 */
function fromKeyword(stack: string): Span | null {
	const words = topLevelCSSWordSpans(stack);
	for (let i = words.length - 2; i > 0; i--) {
		const [start, end] = words[i];
		if (asciiLowercase(stack.slice(start, end)) === "from") return words[i];
	}
	return null;
}

/**
 * Read a slot's family and where it loads from.
 *
 * `from` is the nested form's `from:` declaration. The declaration form has no
 * place for one, so it may end its family with it — `"Inter" from google`,
 * the last top-level `from` — and that is read when `from` is not given.
 *
 * `from`, `system` and `google` are keywords, read in any case as CSS reads
 * one: `FROM Google` is `from google`.
 *
 * Google is the one source a slot loads from; a local file is a `face` entry.
 * Anything else after `from` — the pre-0.5 `from system` and `from "<path>"`
 * among them — is reported and ignored, so the slot reads as the stack it
 * names.
 *
 * Every name passes the trust boundary here, the family and each fallback, so
 * the slot is built from names that cannot leave their declaration. A
 * reference is the one family not reduced: it is read whole by its own grammar
 * ({@link isFamilyReference}), unquoted, as CSS reads a `var()`. A quoted
 * `"var(--x)"` is a string, so a name — one the boundary reduces, and says so.
 */
export function readPreamble(
	familyText: string,
	from: string | undefined,
	slot: string,
	report: Report,
): Preamble {
	let stack = oneLine(familyText);
	let provider: string | undefined;
	if (from !== undefined) {
		provider = unquote(oneLine(from)) || undefined;
	} else {
		const at = fromKeyword(stack);
		const tail = at === null ? "" : unquote(trimCSSWhitespace(stack.slice(at[1])));
		if (at !== null && tail) {
			provider = tail;
			stack = trimCSSWhitespace(stack.slice(0, at[0]));
		}
	}
	if (provider === undefined && asciiLowercase(stack) === "system") return { kind: "system" };

	const raw = splitTopLevel(stack, ",", VALUE_TEXT).map(trimCSSWhitespace);
	const parts = raw.map((s) => trimCSSWhitespace(unquote(s)));
	const fallback = sanitizeFallbacks(parts.slice(1), slot, report);
	const google = provider !== undefined && asciiLowercase(provider) === "google";
	if (provider !== undefined && !google) {
		report.report(
			diagnostic(
				"RI-1217",
				`@font slot "${slot}" loads from "${provider}", which isn't a source. Write \`from: google\` for a Google font, or declare a local file as \`face: url("${provider}");\`. The source was ignored and the slot read as a font stack.`,
			),
		);
	}
	// A reference keeps its own text: the quotes inside `var(--x, "Font 2")` are
	// the fallback family's, and stripping them would leave a stack CSS reads
	// differently than it was written.
	const written = raw[0] ?? "";
	if (isFamilyReference(written)) return { kind: "reference", family: written, fallback, google };
	const family = parts[0] ?? "";
	if (!SAFE_FONT_FAMILY_RE.test(family)) {
		// The fallbacks are what the author wrote, and still what they want
		// behind it: `sans: My Font!!, Inter` is `"My Font", Inter`.
		return {
			kind: "sanitised",
			family: familyThroughBoundary(family, slot, "family", report),
			fallback,
		};
	}
	return { kind: google ? "google" : "stack", family, fallback };
}

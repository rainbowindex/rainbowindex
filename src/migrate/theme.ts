/**
 * `@theme` blocks, read: the declarations a body holds, and where each one's
 * key goes.
 *
 * A Tailwind theme is custom properties named by namespace, so where a token
 * goes is a lookup on its key alone: `--color-*` goes to `@color`,
 * `--breakpoint-*` to `@breakpoint`, and a size in one of the three shadow
 * families no namespace here reads to an `@utility` of its own (shadows.ts).
 * What a declaration then writes, a clear (`initial`) included, is
 * theme-place.ts's.
 *
 * {@link readTailwindTheme} is how the preset generator reads Tailwind's own
 * `theme.css` too, so the preset and a migrated project agree on what every
 * declaration says.
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { scanAtRules } from "../css/at-rules.js";
import { commentsIn, firstCode, withoutComments } from "../css/comments.js";
import { STYLESHEET } from "../css/lexer.js";
import { type Declaration, parseDeclaration } from "../css/rule-body.js";
import { splitTopLevel } from "../css/top-level.js";
import { BARE_SCALE_KEY } from "../theme/scales.js";
import type { Keyframes, ShadowFamily, ThemeDeclaration } from "./model.js";
import { type ShadowKey, shadowKey } from "./shadows.js";
import type { NamespaceStepKind } from "./steps.js";
import { isCustomPropertyName } from "../css/names.js";

/**
 * Tailwind theme namespace → the directive that holds the same tokens, in the
 * order a key is tested: the first prefix that matches wins, so a prefix comes
 * before any shorter one it starts with. `--font-weight-bold` is a weight, not a
 * font.
 */
const NAMESPACES: ReadonlyArray<{ prefix: string; directive: string }> = [
	{ prefix: "--font-weight-", directive: "weight" },
	{ prefix: "--color-", directive: "color" },
	{ prefix: "--font-", directive: "font" },
	{ prefix: "--text-", directive: "text" },
	{ prefix: "--tracking-", directive: "tracking" },
	{ prefix: "--leading-", directive: "leading" },
	{ prefix: "--breakpoint-", directive: "breakpoint" },
	{ prefix: "--radius-", directive: "rounded" },
	{ prefix: "--shadow-", directive: "shadow" },
	{ prefix: "--blur-", directive: "blur" },
	{ prefix: "--ease-", directive: "ease" },
	{ prefix: "--animate-", directive: "animate" },
];

/**
 * Namespaces with no counterpart here, and the step each one reports (what to
 * do about it is steps.ts's).
 *
 * `keep` marks one whose declaration is carried into `:root` all the same. No
 * utility reads it either way — that is what puts it here — but Tailwind emitted
 * it as a real custom property, so hand-written CSS in the same entry may read
 * it with `var()`. Dropping the value would break that rule silently; the
 * manual step is what says no utility comes with it.
 */
const UNSUPPORTED_NAMESPACES: ReadonlyArray<{
	readonly prefix: string;
	readonly step: NamespaceStepKind;
	readonly keep?: true;
}> = [
	{ prefix: "--container-", step: "namespace/container" },
	{ prefix: "--default-", step: "namespace/default" },
	{ prefix: "--max-width-", step: "namespace/max-width" },
	{ prefix: "--spacing-", step: "namespace/spacing", keep: true },
	{ prefix: "--perspective-", step: "namespace/perspective" },
	{ prefix: "--aspect-", step: "namespace/aspect" },
];

/** A `@theme` body, read. */
interface ThemeBody {
	readonly declarations: readonly ThemeDeclaration[];
	readonly keyframes: readonly Keyframes[];
	/** At-rules and statements with no translation, as written. */
	readonly carried: readonly string[];
	/** Comments after the last declaration. */
	readonly closing: readonly string[];
}

/**
 * Split a `@theme` body into declarations, and lift the at-rules out of it.
 *
 * Two things the shared key-value reader cannot do here, both of which
 * Tailwind's own `theme.css` needs. Its `@keyframes` live *inside* the
 * `@theme` block, so a reader that walks straight through the body reads
 * `transform: none` out of a keyframe as if it were a theme token. And its
 * values wrap:
 *
 *     --font-sans:
 *       -apple-system, BlinkMacSystemFont, …;
 *
 * A newline ends an entry in this project's own grammar, so the first line
 * would be `--font-sans` with no value. A `@theme` body is plain CSS
 * declarations, so splitting on a top-level `;` is both simpler and right.
 *
 * A comment belongs to the declaration below it, or to the one before it when
 * it sits on the line that one ended on, as a note after `--color-brand: red;`
 * does. What is neither a declaration nor a keyframe is carried through as
 * written.
 */
export function readThemeBody(body: string): ThemeBody {
	const keyframes: Keyframes[] = [];
	const carried: string[] = [];
	const closing: string[] = [];
	let rest = "";
	let at = 0;
	for (const rule of scanAtRules(body)) {
		rest += body.slice(at, rule.start);
		at = rule.end;
		if (rule.name === "keyframes" && rule.prelude !== "" && rule.body !== null) {
			keyframes.push({ name: rule.prelude, body: rule.body });
		} else {
			carried.push(body.slice(rule.start, rule.end));
		}
	}
	rest += body.slice(at);

	// Each declaration as it is read, with the comments that belong to it so far:
	// one on the line a declaration ended on is that declaration's.
	const read: Array<{ declaration: Declaration; before: string[]; after: string[] }> = [];
	for (const statement of splitTopLevel(rest, ";", STYLESHEET)) {
		const code = trimCSSWhitespace(withoutComments(statement, STYLESHEET));
		// A declaration is read as every declaration is (css/rule-body.ts): CSS
		// whitespace collapses, a string keeps what it holds.
		const declaration = code === "" ? null : parseDeclaration(code);
		if (code !== "" && declaration === null) {
			carried.push(trimCSSWhitespace(statement));
			continue;
		}
		const previous = read.at(-1);
		const codeStart = code === "" ? statement.length : firstCode(statement);
		const before: string[] = [];
		const after: string[] = [];
		for (const comment of commentsIn(statement, STYLESHEET)) {
			if (comment.start > codeStart) after.push(comment.text);
			else if (previous && !statement.slice(0, comment.start).includes("\n")) {
				previous.after.push(comment.text);
			} else before.push(comment.text);
		}
		if (declaration === null) closing.push(...before);
		else read.push({ declaration, before, after });
	}
	return {
		declarations: read.map(({ declaration, before, after }) => ({
			...declaration,
			comments: { before, after },
		})),
		keyframes,
		carried,
		closing,
	};
}

/** One `@theme` rule of a Tailwind stylesheet, read as the migrator reads every one. */
export interface TailwindThemeRule {
	/**
	 * Each declaration's value by its key, in source order. A key declared twice
	 * keeps its first place and its last value, as the cascade does.
	 */
	readonly declarations: ReadonlyMap<string, string>;
	/** Each nested `@keyframes` body, as written, by its name. */
	readonly keyframes: ReadonlyMap<string, string>;
	/** What the body holds that is neither — another at-rule, a statement that is not a declaration — as written. */
	readonly carried: readonly string[];
}

/**
 * Every `@theme` rule of a Tailwind stylesheet, by its prelude: Tailwind's own
 * `theme.css` holds two, `default` and the `default inline reference` its
 * deprecated aliases live in. A prelude written twice keeps the last rule.
 */
export function readTailwindTheme(css: string): Map<string, TailwindThemeRule> {
	const rules = new Map<string, TailwindThemeRule>();
	for (const rule of scanAtRules(css)) {
		if (rule.name !== "theme") continue;
		const { declarations, keyframes, carried } = readThemeBody(rule.body ?? "");
		rules.set(rule.prelude, {
			declarations: new Map(declarations.map(({ property, value }) => [property, value])),
			keyframes: new Map(keyframes.map(({ name, body }) => [name, body])),
			carried,
		});
	}
	return rules;
}

/** Where one theme key goes, whatever its value. */
export type Target =
	/** `--color-brand` — a token of a directive's: `@color { brand: … }`. */
	| { readonly kind: "entry"; readonly directive: string; readonly token: string }
	/** `--text-lg--line-height` — a modifier of a token, which lands on the token's entry. */
	| {
			readonly kind: "modifier";
			readonly directive: string;
			readonly token: string;
			readonly modifier: string;
			/** The key of the token it modifies: `--text-lg`. */
			readonly modifies: string;
	  }
	/** `--drop-shadow-glow` — a size of a family no namespace here reads, as its own `@utility`. */
	| ({ readonly kind: "utility" } & ShadowKey)
	/** `--max-width-prose` — a namespace with no counterpart here. */
	| {
			readonly kind: "unsupported";
			readonly prefix: string;
			/** The step a value in it reports. */
			readonly step: NamespaceStepKind;
			readonly keep: boolean;
	  }
	/** `--*` — the whole default theme. */
	| { readonly kind: "all" }
	/**
	 * `--color-*` — one namespace: the directive that holds its tokens here, and
	 * the shadow family it names. Either is null for a namespace that has none.
	 */
	| {
			readonly kind: "namespace";
			readonly directive: string | null;
			readonly family: ShadowFamily | null;
	  }
	/** `--brand-hue` — a custom property in no namespace, carried into `:root`. */
	| { readonly kind: "root" };

/**
 * The prefix a Tailwind namespace key names its tokens by — `--tab-size-*` is
 * every `--tab-size-…` — or null for a key that names one token. The `-*` is
 * what makes a key a namespace, in a `@theme` block and in `--value()` alike.
 */
export function namespacePrefix(key: string): string | null {
	return isCustomPropertyName(key) && key.endsWith("-*") ? key.slice(0, -1) : null;
}

/**
 * Where one theme key goes. Its value is no part of the answer: `initial` is
 * the removal spelling in both grammars, so a clear lands where the value it
 * clears would have, and what it means there is theme-place.ts's to say.
 */
export function target(key: string): Target {
	// `--namespace-*` names a namespace in Tailwind, and `--*` the whole default
	// theme: neither is a token name.
	if (key === "--*") return { kind: "all" };
	const prefix = namespacePrefix(key);
	if (prefix !== null) {
		const namespace = NAMESPACES.find((n) => n.prefix === prefix);
		return {
			kind: "namespace",
			directive: namespace?.directive ?? null,
			family: shadowKey(key)?.family ?? null,
		};
	}
	if (key === "--spacing") return { kind: "entry", directive: "spacing", token: "base" };

	// Ahead of `--text-`, which `--text-shadow-sm` also starts with. `--drop-shadow`
	// with no suffix is the family's bare utility, `drop-shadow`.
	const shadow = shadowKey(key);
	if (shadow !== null) return { kind: "utility", ...shadow };

	const unsupported = UNSUPPORTED_NAMESPACES.find(
		(n) => key.startsWith(n.prefix) || key === n.prefix.slice(0, -1),
	);
	if (unsupported) {
		const { prefix, step, keep = false } = unsupported;
		return { kind: "unsupported", prefix, step, keep };
	}

	// `--shadow`, `--radius`, `--blur` with no suffix are Tailwind's DEFAULT
	// tokens: every scale here holds them as `DEFAULT`, and writes `--DEFAULT`.
	const bare = NAMESPACES.find((n) => key === n.prefix.slice(0, -1));
	if (bare) return { kind: "entry", directive: bare.directive, token: BARE_SCALE_KEY };

	const namespace = NAMESPACES.find((n) => key.startsWith(n.prefix));
	if (!namespace) return { kind: "root" };
	// `--text-lg--line-height`: a second `--` separates a token from its modifier.
	const name = key.slice(namespace.prefix.length);
	const separator = name.indexOf("--");
	return separator === -1
		? { kind: "entry", directive: namespace.directive, token: name }
		: {
				kind: "modifier",
				directive: namespace.directive,
				token: name.slice(0, separator),
				modifier: name.slice(separator + 2),
				modifies: key.slice(0, namespace.prefix.length + separator),
			};
}

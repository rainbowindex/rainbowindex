/**
 * Class inspector — single-class validation and explanation for editor
 * tooling, read off the exact resolution the compile loop performs.
 *
 * The compiler intentionally drops unknown utilities silently (reserved
 * RI-1001): the build scanner over-collects, so at build time an unresolved
 * candidate is usually noise. Inside an editor the certainty is inverted — a
 * token in a class attribute is meant to be a class — so the inspector
 * finally gives RI-1001 a voice: `validate()` reports WHY a class produces no
 * CSS, with a typo suggestion when one is close enough.
 *
 * Everything here is a function of the theme, held per theme object: a
 * class's answer is the engine's per-theme memo entry (`compileClassMemo`),
 * the same one the compile loop replays, so per-keystroke validation of the
 * same classes is as cheap as a map lookup and the inspector cannot disagree
 * with the build; the suggestion corpora and the variant list are built the
 * first time a theme needs them; and so is the inspector itself, which holds
 * nothing else.
 */

import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { weakMemo } from "../memo.js";
import { type ClassEnumeration, enumerateClassNames } from "../utilities/enumerate.js";
import { WHOLE_NAMES } from "../vocabulary/whole-names.js";
import type { ParsedUtility } from "../utilities/result.js";
import type { CSSDeclaration } from "../utilities/result.js";
import { escapeSelector } from "../css/escape.js";
import { findClosest } from "../suggest.js";
import { listVariants } from "../cascade/variants.js";
import type { VariantInfo } from "../cascade/variants/listing.js";
import { type ClassCompileEntry, compileClassMemo } from "./class-entry.js";

export type ClassValidation =
	| { ok: true }
	| {
			ok: false;
			reason: "unknown-utility" | "unknown-variant" | "invalid-arbitrary";
			/** The failing fragment — the variant for "unknown-variant", the
			 *  base class (variants stripped) otherwise. */
			offender: string;
			/** Closest known name within typo distance, when one exists. */
			suggestion?: string;
	  };

/**
 * What a class compiles to. Where its rule sorts is a comparison, not a field:
 * `EditorSession.compareClasses` (editor/sort.ts).
 */
export interface ClassExplanation {
	parsed: ParsedUtility;
	/** Root declarations before variant wrapping. */
	declarations: CSSDeclaration[];
	/** Escaped selector, including variant suffixes (`.hover\:px-2:hover`). */
	selector: string;
	/** The complete rule text, including wrapping at-rules. */
	css: string;
	/**
	 * A marker class (`group`, `peer/sidebar`): valid, and wearing no CSS of its
	 * own. `declarations` is empty and `css` is "", so a caller rendering a
	 * preview shows nothing; `selector` is the anchor a `group-*` / `peer-*`
	 * variant matches on this element.
	 */
	marker?: true;
}

export interface ClassInspector {
	readonly theme: ResolvedTheme;
	/** Would this class produce CSS under the theme? Reports why not. */
	validate(className: string): ClassValidation;
	/** Structured breakdown + generated CSS, or null when invalid. */
	explain(className: string): ClassExplanation | null;
	/** Every variant the theme resolves (cached). */
	variants(): readonly VariantInfo[];
}

const OK: ClassValidation = Object.freeze({ ok: true });

/**
 * The finite completion universe of a theme (utilities/enumerate.ts), built once
 * per theme: the editor session's `enumerate()` and the inspector's suggestion
 * corpus read the same one. Shared, so treat it as read-only.
 */
export const classEnumerationOf: (theme: ResolvedTheme) => ClassEnumeration =
	weakMemo(enumerateClassNames);

/** Every variant the theme resolves, frozen. */
const variantsOf = weakMemo((theme: ResolvedTheme): readonly VariantInfo[] =>
	Object.freeze(listVariants(theme)),
);

/** Concrete variant names — pattern families can't be typo targets. */
const variantCorpusOf = weakMemo((theme: ResolvedTheme): string[] =>
	variantsOf(theme)
		.filter((v) => v.kind !== "pattern")
		.map((v) => v.name),
);

/** Whole-name suggestion corpus: built-in statics + custom static
 *  utilities + the enumerated completion universe, so value typos
 *  (bg-blu-500) suggest their concrete neighbor. Built on the first
 *  unknown-utility miss — enumeration walks the whole value-space table. */
const utilityCorpusOf = weakMemo((theme: ResolvedTheme): string[] => {
	const names = new Set<string>(WHOLE_NAMES);
	for (const custom of theme.customUtilities) {
		if (!custom.functional) names.add(custom.name);
	}
	for (const entry of classEnumerationOf(theme).classes) names.add(entry.name);
	return [...names];
});

/** The anchor a marker class puts on its element: what a `group-*` / `peer-*` variant matches. */
export function markerSelector(parsed: ParsedUtility): string {
	return `.${escapeSelector(parsed.utility)}`;
}

/** What `explain()` says of an entry: its rule, its marker anchor, or nothing. */
function explanationOf(entry: ClassCompileEntry): ClassExplanation | null {
	const { parsed } = entry;
	switch (entry.kind) {
		case "rule":
			return {
				parsed,
				declarations: [...entry.declarations],
				selector: entry.rule.selector,
				css: entry.rule.css,
			};
		case "marker":
			// Valid with no rule — the one case where those two go together. The
			// selector is what a relational variant will look for, which is the
			// only useful thing to show for a class that emits nothing.
			return {
				parsed,
				declarations: [],
				selector: markerSelector(parsed),
				css: "",
				marker: true,
			};
		default:
			return null;
	}
}

/** What `validate()` says of an entry. */
function validationOf(entry: ClassCompileEntry, theme: ResolvedTheme): ClassValidation {
	switch (entry.kind) {
		case "rule":
		case "marker":
		case "empty":
			return OK;
		case "unknown-variant": {
			const suggestion = findClosest(entry.variant, variantCorpusOf(theme));
			return {
				ok: false,
				reason: "unknown-variant",
				offender: entry.variant,
				...(suggestion ? { suggestion } : {}),
			};
		}
		case "unknown-utility": {
			const { base } = entry.parsed;
			// The compile loop's own RI-1002 reading, not a second one: bracket
			// syntax the loop would report as a malformed arbitrary value is that,
			// not a typo'd utility name.
			if (entry.arbitraryWarning !== null) {
				return { ok: false, reason: "invalid-arbitrary", offender: base };
			}
			const suggestion = findClosest(base, utilityCorpusOf(theme));
			return {
				ok: false,
				reason: "unknown-utility",
				offender: base,
				...(suggestion ? { suggestion } : {}),
			};
		}
	}
}

/** The inspector of a theme: one per theme object, shared, since it holds nothing of its own. */
export const createClassInspector: (theme: ResolvedTheme) => ClassInspector = weakMemo(
	(theme: ResolvedTheme) => ({
		theme,
		validate: (className) => validationOf(compileClassMemo(className, theme), theme),
		explain: (className) => explanationOf(compileClassMemo(className, theme)),
		variants: () => variantsOf(theme),
	}),
);

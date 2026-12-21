/**
 * `@custom-variant` → `@custom`, except for `dark`, and except for a name a
 * built-in variant answers.
 *
 * Every `@custom-variant` is read as the compiler reads the `@custom` it would
 * become (oracle.ts), since the two spell a variant alike: what is translated is
 * what the translation will be read as.
 *
 * `dark` is built in here, and what a Tailwind project's `dark` variant says —
 * a media query, or a selector toggled on an ancestor — is exactly what
 * `@color dark { variant: … }` configures. So a `dark` variant becomes that
 * setting rather than a custom variant that would fight the built-in one, and
 * a shape the setting cannot express is reported rather than guessed at.
 *
 * Every other name could take over a built-in's in Tailwind — its own docs
 * override `hover` that way — while here a built-in is asked first
 * (cascade/variants.ts): a `@custom` of a name a built-in answers is reported
 * (RI-1017) and skipped, and the class goes on meaning the built-in. Which
 * names those are depends on the finished theme — `tablet` is one once a
 * `@theme` block declares the breakpoint — so the variants are settled once
 * every statement is read ({@link settleCustomVariants}), each by what it says.
 */

import { CSS_WHITESPACE_CHARS, oneLine, trimCSSWhitespace } from "../css/whitespace.js";
import type { AtRule } from "../css/at-rules.js";
import { STYLESHEET } from "../css/lexer.js";
import { splitTopLevel } from "../css/top-level.js";
import type { DarkVariantStrategy } from "../theme/dark-mode.js";
import type { CustomVariant } from "../theme/resolved-theme.js";
import type {
	CustomVariantText,
	DarkVariant,
	Reading,
	ReadVariant,
	SettledVariant,
	Statement,
	StepOutput,
	Theme,
} from "./model.js";
import { builtInDoesTheSame, declaredCustomVariant, variantTheme } from "./oracle.js";
import { printCustom } from "./print.js";
import { removeStatement } from "./statements.js";
import { type ManualStep, manualStep } from "./steps.js";
import { isBuiltInVariant } from "../cascade/variants.js";

/** Where a variant's name ends in its prelude: at whitespace, or its `(`. */
const NAME_END_RE = new RegExp(`[${CSS_WHITESPACE_CHARS}(]`);

/** `rule`, a `@custom-variant`, as written: its name, and what follows it or its body. */
function customVariantText({ prelude, body }: AtRule): CustomVariantText {
	const name = prelude.split(NAME_END_RE)[0] ?? "";
	return body === null
		? { form: "inline", name, rest: trimCSSWhitespace(prelude.slice(name.length)) }
		: { form: "block", name, body };
}

/** The `prefers-color-scheme` query a `dark` variant applies under, which is the default strategy. */
const DARK_MEDIA_RE = /^@media \(prefers-color-scheme: ?dark\)$/;

/**
 * The strategy a `dark` variant describes, as the compiler reads it, or null
 * when `@color dark` has no spelling for it.
 *
 * `selector(<sel>)` compiles `dark:` to `:where(<sel>, <sel> *) &`, which is
 * what Tailwind's `&:where(<sel>, <sel> *)` and shadcn's `&:is(<sel> *)` mean.
 */
function darkStrategy(variant: CustomVariant | null): DarkVariantStrategy | null {
	if (variant === null) return null;
	if (variant.kind === "at-rule") {
		return variant.selector === undefined && DARK_MEDIA_RE.test(oneLine(variant.atRule))
			? { kind: "media" }
			: null;
	}
	const inner = /^&:(?:where|is)\((.+)\)$/.exec(oneLine(variant.selector))?.[1];
	if (inner === undefined) return null;
	const parts = splitTopLevel(inner, ",", STYLESHEET).map(trimCSSWhitespace);
	if (parts.length === 1 && parts[0].endsWith(" *")) {
		return { kind: "selector", selector: trimCSSWhitespace(parts[0].slice(0, -2)) };
	}
	if (parts.length === 2 && parts[1] === `${parts[0]} *`) {
		return { kind: "selector", selector: parts[0] };
	}
	return null;
}

/** What a manual step about a variant names it by. */
function foundText(variant: CustomVariantText): string {
	return `@custom-variant ${variant.name} ${variant.form === "inline" ? variant.rest : "{ … }"}`;
}

/**
 * Read one `@custom-variant`: `dark` is settled here, by what it says, and any
 * other is settled once the theme is read ({@link settleCustomVariants}).
 */
export function translateCustomVariant(reading: Reading, statement: Statement): void {
	const { rule, comments } = statement;
	removeStatement(reading, statement);
	const variant = customVariantText(rule);
	if (variant.name !== "dark") {
		reading.variants.push({ variant, comments });
		return;
	}
	const strategy = darkStrategy(declaredCustomVariant(printCustom(variant, variant.name)));
	if (strategy !== null) {
		reading.dark = { strategy, comments };
		return;
	}
	reading.steps.push(manualStep("variant/dark-shape", foundText(variant)));
}

// ---------------------------------------------------------------------------
// A name a built-in answers
// ---------------------------------------------------------------------------

/** What a variant that takes a built-in's name is kept under: a prefix no built-in family opens with. */
const RENAMED_PREFIX = "custom-";

/**
 * Settle every `@custom-variant` but `dark`, once the theme is read: each is a
 * `@custom` under its own name, unless a built-in answers that name. Then:
 *
 * - When the built-in does what the variant says, the declaration is dropped
 *   and a comment says why: the class means what it meant.
 * - When it does something else, the variant is kept as `@custom custom-<name>`,
 *   and a manual step says which classes to change. The migration rewrites no
 *   markup, so until a person does, they mean the built-in.
 * - When `custom-<name>` is taken, by a built-in or by another of the file's
 *   variants, it is left out, and the step says to choose a name.
 *
 * A variant the compiler refuses for what it says is written as it was, and
 * the compile reports it: what it would mean is not known either.
 */
export function settleCustomVariants(
	found: readonly ReadVariant[],
	theme: Theme,
	dark: DarkVariant | null,
): StepOutput & { readonly settled: readonly SettledVariant[] } {
	const settled: SettledVariant[] = [];
	const steps: ManualStep[] = [];
	const statements = found.map(({ variant }) => printCustom(variant, variant.name));
	const own = statements.map(declaredCustomVariant);
	const resolved = variantTheme(
		theme.directives.get("breakpoint"),
		dark?.strategy ?? null,
		statements,
	);
	const names = new Set(found.map(({ variant }) => variant.name));
	const write = (comments: readonly string[], text: string): void => {
		settled.push({ text: [...comments, text].join("\n"), isCustom: true });
	};

	found.forEach(({ variant, comments }, index) => {
		const { name } = variant;
		const authored = own[index];
		if (authored === null || !isBuiltInVariant(name, resolved)) {
			write(comments, statements[index]);
			return;
		}
		if (builtInDoesTheSame(name, authored, resolved)) {
			settled.push({
				text: [
					...comments,
					`/* \`${name}:\` is built in here and does what its \`@custom-variant\` did, so the declaration was dropped. */`,
				].join("\n"),
				isCustom: false,
			});
			return;
		}

		// Kept as `@custom <renamed>`, or left out where that name is taken.
		const renamed = `${RENAMED_PREFIX}${name}`;
		const taken = names.has(renamed) || isBuiltInVariant(renamed, resolved);
		if (!taken) write(comments, printCustom(variant, renamed));
		steps.push(
			manualStep(
				taken ? "variant/built-in-taken" : "variant/built-in-renamed",
				foundText(variant),
				name,
				renamed,
			),
		);
	});
	return { settled, steps };
}

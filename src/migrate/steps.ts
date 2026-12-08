/**
 * Every manual step the migrator can report, by kind: the one catalogue of what
 * it says about a construct it cannot translate.
 *
 * A {@link ManualStep} names its kind, so a step is something a caller can
 * group, count or test for without reading its prose, and rewording a reason
 * changes nothing a test means to check. The prose is here, keyed by that kind,
 * with what varies — the namespace, the token, the value — as the builder's
 * parameters; the tables that decide *when* a step is said (read.ts
 * `NO_COUNTERPART`, imports.ts `IMPORT_OPTIONS`, theme.ts
 * `UNSUPPORTED_NAMESPACES`, preset-scales.ts `BUILT_IN_CLEARS`) keep only
 * their behaviour and the kind they report. A modifier's place on its entry is
 * modifiers.ts' `PLACED`, which says what to write when that entry is missing
 * beside how the modifier lands, and the step takes it as its action.
 */

/** What a step says, given what varies. */
interface Prose {
	readonly reason: string;
	readonly action?: string;
}

/** The reason every namespace with no counterpart shares. */
const noNamespace = (prefix: string) => `The \`${prefix}*\` namespace has no counterpart.`;

const STEPS = {
	// At-rules with no counterpart (read.ts).
	"at-rule/plugin": () => ({
		reason: "`@plugin` has no Rainbow Index equivalent.",
		action: "Reimplement what the plugin added with `@utility` and `@custom`.",
	}),
	"at-rule/config": () => ({
		reason: "`@config` has no Rainbow Index equivalent.",
		action: "A v3 JavaScript config isn't read. Move the values into directives.",
	}),
	"at-rule/reference": () => ({
		reason: "`@reference` has no Rainbow Index equivalent.",
		action: "Remove it; Rainbow Index resolves the theme from the entry itself.",
	}),
	"at-rule/variant": () => ({
		reason: "`@variant` applies a variant to a rule body, and there's no equivalent.",
		action: "Write the variant on the class, or express it as a nested selector.",
	}),

	// Options on `@import "tailwindcss"`, and `@layer` (imports.ts).
	"import-option/prefix": () => ({
		reason: "Rainbow Index has no class prefix, so every prefixed class stops resolving.",
		action: "Remove the prefix from your classes: `tw:flex` becomes `flex`.",
	}),
	"import-option/important": () => ({
		reason: "Rainbow Index has no switch that makes every utility `!important`.",
		action: "Add `!` to the classes that need it: `p-4!`.",
	}),
	"import-option/source": () => ({
		reason: "It set where Tailwind's automatic source detection looks, or turned it off.",
		action:
			"Rainbow Index scans `*.html` and `src/**` unless an `@source` names files. Name what should be scanned with `@source`, relative to the project root.",
	}),
	"import-option/theme": () => ({
		reason: "It changed how Tailwind emits theme variables.",
		action:
			"Rainbow Index emits the tokens your classes use as `var()` references. Check anything that relied on the option.",
	}),
	"layer/one-name": (name: string) => ({
		reason: `It's plain CSS and still declares the layer, but one name on its own is also the removed spelling of \`@cascade\`, so every build warns RI-1046.`,
		action: `To stop the warning, list it with the layer that follows it: \`@layer ${name}, <next>;\`. Write \`@cascade ${name};\` only if every generated rule should go in that layer.`,
	}),

	// `@theme` (theme-place.ts).
	"theme/inline": () => ({
		reason: "`@theme inline` emits resolved values rather than variable references.",
		action:
			"Rainbow Index emits `var()` references so a token follows the cascade. Check any place you relied on the inlined value.",
	}),
	"theme/important": () => ({
		reason:
			"`!important` on a theme token has no counterpart: a directive entry takes a value and nothing else, so the token was kept without it.",
		action:
			"Under Tailwind the flag only made the custom property win its own cascade. If a utility has to win, add `!` to its class: `p-4!`.",
	}),
	"theme/shadow-value": (family: string, utility: string) => ({
		reason: `A \`${family}\` size is an \`@utility\` made from \`${family}-[…]\`, and this value can't be written in one.`,
		action: `Define \`@utility ${utility}\` by hand.`,
	}),
	"theme/font-reads-differently": (message: string) => ({
		reason: `The compiler reads this \`@font\` entry differently: ${message}`,
		action: "Rename the family in the migrated file, and change what the project loads to match.",
	}),

	// Namespaces with no counterpart (theme.ts), each given its prefix as the
	// table there spells it.
	"namespace/container": (prefix: string) => ({
		reason: noNamespace(prefix),
		action: "Rainbow Index's container ladder is built in; drop these.",
	}),
	"namespace/default": (prefix: string) => ({
		reason: noNamespace(prefix),
		action: "A Tailwind internal, and its `--theme()` value is Tailwind's own function. Drop it.",
	}),
	"namespace/max-width": (prefix: string) => ({
		reason: noNamespace(prefix),
		action: "Use an arbitrary value: `max-w-[65ch]`.",
	}),
	"namespace/spacing": (prefix: string) => ({
		reason: noNamespace(prefix),
		action:
			"`@spacing` sets only the `base` step, so a named step has no entry. The property is kept in `:root`, so your own `var(--spacing-*)` still resolves, but there's no `h-header` utility. Use an arbitrary value, `h-[4rem]`, or define an `@utility`.",
	}),
	"namespace/perspective": (prefix: string) => ({
		reason: noNamespace(prefix),
		action: "Use an arbitrary value: `perspective-[800px]`.",
	}),
	"namespace/aspect": (prefix: string) => ({
		reason: noNamespace(prefix),
		action: "Use an arbitrary value: `aspect-[16/10]`.",
	}),

	// Clears (theme-place.ts, preset-scales.ts).
	"clear/built-in/color": () => ({
		reason:
			"`white` and `black` are color keywords this compiler always knows, not `@color` entries, so no removal takes them away.",
		action:
			"`bg-white` and `text-black` keep resolving. Declare the color you do want and use its name, or check nothing relied on those classes being gone.",
	}),
	"clear/built-in/font": () => ({
		reason:
			"An undeclared `@font` slot falls back to the system stack for `sans`, `serif` and `mono`, so no removal takes the slot away.",
		action:
			"`font-sans`, `font-serif` and `font-mono` keep resolving with the system stacks. Declare the family you want in `@font`, or check nothing relied on those classes being gone.",
	}),
	"clear/built-in/spacing": () => ({
		reason:
			"`@spacing` carries one built-in base step, and `base: initial` isn't a length, so there's no removal for it.",
		action:
			"Every spacing utility (`p-4`, `gap-2`, `w-8`) keeps resolving off the built-in base. Set `@spacing { base: … }` to the step you want.",
	}),
	"clear/built-in/container": () => ({
		reason:
			"Rainbow Index's container ladder is built in rather than a theme namespace, so there's no removal for it.",
		action:
			"`max-w-sm` and the rest of the ladder keep resolving. Use an arbitrary value, `max-w-[65ch]`, where you need a width the ladder doesn't have.",
	}),
	"clear/shadow-family": (family: string) => ({
		reason: `\`${family}-*\` is an \`@utility\` family in \`rainbowindex/tailwind.css\`, the preset this file imports, and an \`@utility\` is deleted rather than removed.`,
		action: `Copy the preset's other \`@utility\` blocks into this file and drop the \`@import "rainbowindex/tailwind.css"\` line, or leave \`${family}-*\` in place.`,
	}),
	"clear/no-counterpart": (prefix: string) => ({
		reason: `The \`${prefix}*\` namespace has no counterpart, so there's nothing to remove.`,
		action: "Nothing to do: no utility here reads that namespace.",
	}),
	"clear/all": (shipped: readonly string[]) => ({
		reason:
			"It cleared Tailwind's whole default theme, and this file imports `rainbowindex/tailwind.css`, which is that theme.",
		action:
			shipped.length === 0
				? "Delete that `@import` and the comment above it, so only what this file declares will exist."
				: `Delete that \`@import\` and the comment above it. What Rainbow Index ships of its own is removed in this file's ${shipped.map((directive) => `\`@${directive}\``).join(", ")} ${shipped.length === 1 ? "block" : "blocks"}, so only what this file declares will exist.`,
	}),

	// Per-token modifiers (modifiers.ts).
	"modifier/cleared": (directive: string, token: string, modifier: string) => ({
		reason: `A \`--${modifier}\` is part of the \`@${directive}\` entry for \`${token}\`, not an entry of its own, so it can't be removed on its own.`,
		action: `Declare \`${token}\` in \`@${directive}\` with the value you want, or remove it with \`${token}: initial;\`.`,
	}),
	"modifier/no-equivalent": (directive: string, modifier: string) => ({
		reason: `A per-token \`--${modifier}\` has no \`@${directive}\` equivalent.`,
		action: "Set it on the element, or define an `@utility`.",
	}),
	"modifier/no-entry": (modified: string, action: string) => ({
		reason: `It modifies \`${modified}\`, which this file doesn't define.`,
		action,
	}),

	// Animations and keyframes (keyframes.ts).
	"animate/no-keyframes": () => ({
		reason: "No matching `@keyframes` was found in this file.",
		action: "Add the keyframes to an `@animate` entry, or drop the token.",
	}),
	"keyframes/imported-elsewhere": (name: string, imports: readonly string[]) => ({
		reason: `It went into the \`@animate ${name}\` entry, and nothing in this entry names it, but ${imports.map((s) => `\`${s}\``).join(", ")} is imported here and this migration reads only the entry.`,
		action: `\`@animate\` emits the keyframes where \`animate-${name}\` is used. If a rule in an imported stylesheet writes \`animation: ${name}\`, give it that utility or keep a copy of the keyframes beside it.`,
	}),

	// `@source` (sources.ts).
	"source/not-inline": () => ({
		reason: "`@source not inline()` has no counterpart.",
		action: "Remove it. A class it kept out of the build is emitted wherever your source uses it.",
	}),
	"source/inline-braces": () => ({
		reason:
			"Brace expansion in `@source inline()` is Tailwind's. Here each word is added as written.",
		action: "List the classes the braces expanded to.",
	}),
	"source/no-base": () => ({
		reason:
			"Tailwind resolves `@source` from the stylesheet and Rainbow Index from the project root, and where this stylesheet sits wasn't given.",
		action: "Rewrite the pattern relative to the project root.",
	}),
	"source/outside-root": (pattern: string) => ({
		reason: `\`${pattern}\` resolves outside the project root, which Rainbow Index doesn't scan (RI-1404).`,
		action:
			'Move those files inside the project. For an installed package, use `@source "node_modules/<package>/…"`.',
	}),

	// `@utility` bodies (utility.ts).
	"utility/modifier": () => ({
		reason:
			"`--modifier()` reads the `/…` part of the class, which a Rainbow Index custom utility never sees.",
		action:
			"Put the value in the class suffix instead, as in `@utility op-50 { … var(--value) … }`, or declare one `@utility` per value.",
	}),
	"utility/lookup": (
		namespace: string,
		stem: string,
		example: string,
		tokens: readonly string[],
	) => {
		const carried =
			tokens.length === 0
				? ""
				: ` This file's ${tokens.map((token) => `\`${token}\``).join(", ")} ${tokens.length === 1 ? "is" : "are"} in \`:root\`, so \`var()\` reaches ${tokens.length === 1 ? "it" : "them"}.`;
		return {
			reason: `\`${namespace}\` looks the suffix up in a theme namespace; Rainbow Index substitutes the suffix itself, with no lookup.${carried}`,
			action: `Declare one utility per token, as in \`@utility ${stem}-<token> { … var(${example}-<token>) … }\`, or move the tokens into a directive scale that already has a utility family.`,
		};
	},
	"utility/bracketed-type": (placeholder: string, name: string) => ({
		reason:
			"A bracketed type accepts only an arbitrary value, and Rainbow Index runs no type check, so the restriction has no spelling.",
		action: `Write \`${placeholder}\` if accepting a bare suffix as well as \`[…]\` is acceptable. \`${name}\` then resolves both.`,
	}),
	"utility/literals": (stem: string, literals: readonly string[]) => ({
		reason: "A quoted argument matches a fixed list of literal suffixes.",
		action: `Declare one static \`@utility\` per literal: ${literals
			.map((arg) => `\`@utility ${stem}-${arg.slice(1, -1)}\``)
			.join(", ")}.`,
	}),
	"utility/unknown-type": (inner: string, placeholder: string) => ({
		reason: `\`${inner}\` isn't a CSS data type this translation recognizes, so what \`--value()\` would substitute is unclear.`,
		action: `Write \`${placeholder}\` if the class suffix is the value.`,
	}),

	// `@custom-variant` (variants.ts).
	"variant/dark-shape": () => ({
		reason:
			"`dark` is built in, and its strategy is `@color dark { variant: … }`, which takes a media query or a selector matched on an ancestor. This variant is neither.",
		action:
			"Set `variant: selector(<selector>)` or `variant: appearance` in `@color dark`, as theming.md shows, or give the variant another name and keep it as `@custom`.",
	}),
	"variant/built-in-renamed": (name: string, renamed: string) => ({
		reason: shadowedReason(name, `so it's kept as \`@custom ${renamed}\`.`),
		action: `Change \`${name}:\` to \`${renamed}:\` in every class that uses it: \`${name}:underline\` becomes \`${renamed}:underline\`. The migration rewrites no markup and no \`@apply\`. ${untilThen(name)}`,
	}),
	"variant/built-in-taken": (name: string, renamed: string) => ({
		reason: shadowedReason(
			name,
			`and \`${renamed}\`, the name it would be kept under, is taken, so it was left out.`,
		),
		action: `Declare it as \`@custom <name>\` under a name nothing else has, and change \`${name}:\` to \`<name>:\` in every class that uses it. ${untilThen(name)}`,
	}),
} satisfies Readonly<Record<string, (...args: never[]) => Prose>>;

/** Why a custom variant a built-in answers, doing something else, cannot keep its name; `fate` says what became of it. */
function shadowedReason(name: string, fate: string): string {
	return `\`${name}\` is a variant built in here, and a built-in is asked before a \`@custom\` one, so \`@custom ${name}\` would never apply (RI-1017). This one does something else, ${fate}`;
}

/** What the classes mean until a person changes them. */
function untilThen(name: string): string {
	return `Until then those classes are the built-in \`${name}:\`.`;
}

/** A kind of manual step: a key of the catalogue. */
export type ManualStepKind = keyof typeof STEPS;

/**
 * Something the migrator could not do, and the person now has to: one step of
 * the catalogue (steps.ts), which says it.
 */
export interface ManualStep {
	/** What kind of step it is: a key of the catalogue, stable across rewordings. */
	readonly kind: ManualStepKind;
	/** What was found, verbatim enough to grep for. */
	readonly found: string;
	/** Why it cannot be translated. */
	readonly reason: string;
	/** What to do instead, when there is a next step. */
	readonly action?: string;
}

/** The step a value in a namespace with no counterpart reports, given the namespace's prefix. */
export type NamespaceStepKind = Extract<ManualStepKind, `namespace/${string}`>;

/** The step of `kind` about `found`, its prose made from `args`. */
export function manualStep<K extends ManualStepKind>(
	kind: K,
	found: string,
	...args: Parameters<(typeof STEPS)[K]>
): ManualStep {
	const prose = (STEPS[kind] as (...given: typeof args) => Prose)(...args);
	return { kind, found, ...prose };
}

/** `@register`: custom-property registrations, which the build emits as `@property` rules. */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { unquote } from "../css/escape.js";
import { commaList } from "../css/top-level.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { PropertyRegistration } from "../css/print.js";
import { emptyEntry, keyValueEntries, splitDashed } from "./entries/policy.js";
import type { ResolveContext } from "./foundation.js";
import {
	aFlag,
	anyValue,
	FLAG_WORDS,
	type OptionSchema,
	option,
	readOptions,
	unknownKey,
} from "./options.js";
import { isCustomPropertyName } from "../css/names.js";

/** A registration's descriptors, as `@property` names them. */
interface Descriptors {
	syntax?: string;
	inherits?: boolean;
	"initial-value"?: string;
}

/**
 * A registration's descriptors. Any key starting with `--` is a property of
 * its own instead, whose value is its `initial-value`; the schema never sees
 * those.
 */
const REGISTER_OPTIONS: OptionSchema<Descriptors> = {
	options: {
		syntax: option(anyValue),
		inherits: option(aFlag, (key, value) =>
			diagnostic(
				"RI-1031",
				`Invalid @register ${key} "${value}". Use ${FLAG_WORDS}. The entry was ignored.`,
			),
		),
		"initial-value": option(anyValue),
	},
	unknown: (key, _value, _about, takes) =>
		diagnostic(
			"RI-1031",
			`Unknown @register entry "${key}". Use ${takes("or", ['a "--custom-property: <initial>" entry'])}.`,
		),
};

/** Normalize a `syntax` descriptor: strip its quotes, then re-quote (a
 *  `@property` syntax descriptor must be a string). Reports whether the
 *  syntax is the universal `*`, for which `initial-value` is optional. */
function normalizeSyntax(raw: string | undefined): { quoted: string; universal: boolean } {
	const unquoted = trimCSSWhitespace(unquote(raw ?? "*"));
	return { quoted: `"${unquoted}"`, universal: unquoted === "*" };
}

/**
 * A name redefined in a later block — or a later file — overrides the earlier
 * one rather than emitting two conflicting `@property` rules.
 */
export function registerRedefined(name: string): Diagnostic {
	return diagnostic(
		"RI-1030",
		`@register property "${name}" is declared more than once. The last definition wins. Remove the earlier one.`,
	);
}

/**
 * Read an `@register` directive into zero or more property registrations.
 *
 * Two authoring forms are supported:
 *
 * 1. **Grouped name list** — names in the modifier share one definition in the body:
 *    ```css
 *    @register --a, --b, --c { syntax: "<length>"; inherits: false; initial-value: 0px; }
 *    ```
 * 2. **Shared-defaults block** — block-level `syntax`/`inherits`/`initial-value`
 *    defaults plus one `--name: <initial>` entry per property:
 *    ```css
 *    @register { syntax: "<length>"; inherits: false; --a: 0px; --b: 8px; }
 *    ```
 *
 * `inherits` defaults to `false` and `syntax` to `"*"`. A typed (non-universal)
 * registration with no `initial-value` is dropped with a warning, since the
 * browser would ignore it anyway.
 */
export function readRegister({ prelude, entries, report }: ResolveContext): PropertyRegistration[] {
	// A `--` key is a property of its own, whose value is its `initial-value`,
	// and one left empty takes the block's. Every other key is a descriptor of
	// the shared definition.
	const [bodyNames, descriptorEntries] = splitDashed(
		keyValueEntries(entries, report, {
			stray: ({ text }) => ({ say: unknownKey(REGISTER_OPTIONS, text, "", report.directive) }),
			empty: (entry) =>
				isCustomPropertyName(entry.key)
					? { read: entry }
					: { say: emptyEntry(report.directive, entry.key) },
		}),
	);
	const descriptors = readOptions(REGISTER_OPTIONS, descriptorEntries, report);

	const { quoted: syntax, universal } = normalizeSyntax(descriptors.syntax);
	const inherits = descriptors.inherits ?? false;
	const initialRaw = descriptors["initial-value"];

	const out: PropertyRegistration[] = [];

	// Dedup (last-wins) is applied globally in the resolver so it spans multiple
	// @register directives, not just repeats within a single block.
	const add = (name: string, initial: string | undefined) => {
		if (!isCustomPropertyName(name)) {
			report.report(
				diagnostic(
					"RI-1028",
					`Invalid @register property name "${name}". Start the name with "--", as in --my-var. It was skipped.`,
				),
			);
			return;
		}
		if (!universal && !initial) {
			report.report(
				diagnostic(
					"RI-1029",
					`@register property "${name}" has syntax ${syntax} but no initial-value, and browsers ignore a typed @property without one. Add an initial-value or use syntax "*". It was skipped.`,
				),
			);
			return;
		}
		out.push({ name, syntax, inherits, initial: initial || undefined });
	};

	const modifierNames = commaList(prelude ?? "");

	// Form 1: the body is one shared definition applied to every listed name.
	for (const name of modifierNames) add(name, initialRaw);
	// Per-property entries are always honored (their own value is the
	// initial-value, falling back to a block-level initial-value when omitted).
	// This also covers Form 2 when no modifier names are present.
	for (const { key, value } of bodyNames) add(key, value || initialRaw);

	if (modifierNames.length === 0 && bodyNames.length === 0) {
		report.report(
			diagnostic(
				"RI-1031",
				`@register declared no properties. Provide a name list (\`@register --a, --b { … }\`) or "--name: <initial>" entries.`,
			),
		);
	}

	return out;
}

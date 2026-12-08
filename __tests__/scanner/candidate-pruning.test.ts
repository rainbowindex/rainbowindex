/**
 * What a variant config gives the editor's reading (`extractClassCandidates`,
 * scanner/class-extraction.ts): its class lists, and none of its structure, unless
 * the file also writes the same token as a class elsewhere. Every row is read
 * through `expectReading` (helpers/candidates.ts), so each also proves value
 * parity with the build's reading. The origin a kept class carries is
 * origins.test.ts's: here a kept value is read with any origin, a pruned one is
 * absent.
 */

import { describe } from "vitest";
import { expectReading, keptAndDropped, type ReadingRow } from "../helpers/candidates.js";
import { rows } from "../helpers/rows.js";

/**
 * A row of a config whose class `written` carries the prefix that names the
 * variant key `key`: the class is read, and the key stays structure.
 */
const prefixed = (content: string, written: string, key: string): [string, ReadingRow] => [
	content,
	{ path: "a.tsx", content, values: keptAndDropped([written], [key]) },
];

describe("a variant config's structure", () => {
	// A variant config's keys are structure — the names of variants, values,
	// slots — and only the config's own reader reads the config, so they are no
	// classes unless the file also writes them as one. Each row: what is read,
	// and what is not.
	describe("reads and leaves", () => {
		rows<ReadingRow>(
			{
				"a structural key nothing quotes elsewhere": {
					path: "a.ts",
					content: `const v = cva("flex", { variants: { rounded: { yes: "rounded-lg" } } });`,
					values: keptAndDropped(["flex", "rounded-lg"], ["rounded", "yes", "variants"]),
				},
				"a key quoted outside the call": {
					path: "a.tsx",
					content: `const v = cva("flex", { variants: { rounded: { yes: "rounded-lg" } } });\nconst el = <div className="rounded" />;`,
					values: keptAndDropped(["rounded", "rounded-lg"], ["yes"]),
				},
				"a key a className elsewhere uses, beside an unquoted default": {
					path: "a.tsx",
					content: `const chip = tv({ variants: { rounded: { true: "rounded-full" } }, defaultVariants: { rounded: true } });\nexport const Tag = () => <span className="rounded border" />;`,
					values: keptAndDropped(
						["rounded", "rounded-full", "border"],
						["variants", "defaultVariants", "true"],
					),
				},
				"keys the config also writes as classes, which are the values' classes": {
					path: "a.tsx",
					content: `export const box = cva("p-2", { variants: { hidden: { true: "hidden" }, truncate: { true: "truncate" }, layout: { flex: "flex gap-2", grid: "grid gap-4" } }, defaultVariants: { layout: "flex" } });`,
					values: keptAndDropped(
						["p-2", "hidden", "truncate", "flex", "grid", "gap-2", "gap-4"],
						["layout", "true", "variants", "defaultVariants"],
					),
				},
				"tv's base, slots and variants": {
					path: "a.tsx",
					content: `export const bar = tv({ base: "p-2", slots: { icon: "icon size-4" }, variants: { sticky: { true: "sticky top-0" } } });`,
					values: keptAndDropped(
						["p-2", "icon", "size-4", "sticky", "top-0"],
						["base", "slots", "variants", "true"],
					),
				},
				"a key the base classes before the config write": {
					path: "a.tsx",
					content: `const box = cva("relative", { variants: { relative: { yes: "z-10" } } });`,
					values: keptAndDropped(["relative", "z-10"], ["yes"]),
				},
				"quoted keys, even where the config writes classes": {
					path: "a.tsx",
					content: `const button = cva("inline-flex", { variants: { size: { sm: "h-8", "icon-sm": "size-8", "icon-lg": \`size-10\` } }, compoundVariants: [{ size: "icon-sm", class: "rounded-full" }] });`,
					values: keptAndDropped(
						["inline-flex", "h-8", "size-8", "size-10", "rounded-full"],
						["size", "sm", "icon-sm", "icon-lg"],
					),
				},
				"values a default and a compound variant name": {
					path: "a.tsx",
					content: `const button = cva("inline-flex items-center", { variants: { intent: { primary: "bg-red-500 text-white", secondary: "border border-red-500" } }, defaultVariants: { intent: "primary" }, compoundVariants: [{ intent: "secondary", class: "hover:bg-red-50" }] });`,
					values: keptAndDropped(
						[
							"inline-flex",
							"items-center",
							"bg-red-500",
							"text-white",
							"border",
							"border-red-500",
							"hover:bg-red-50",
						],
						["primary", "secondary", "intent"],
					),
				},
				"a value only a default variant quotes": {
					path: "a.tsx",
					content: `const button = cva("inline-flex", { variants: { intent: { primary: "bg-red-500" } }, defaultVariants: { intent: "primary" } });`,
					values: keptAndDropped(["inline-flex", "bg-red-500"], ["intent", "primary"]),
				},
				// The tail of a template that never closes still quotes `rounded`.
				"a key an unterminated template's tail quotes": {
					path: "a.tsx",
					content:
						'const chip = tv({ variants: { rounded: { true: "rounded-full" } } });\nconst s = `rounded',
					values: keptAndDropped(["rounded", "rounded-full"], ["variants"]),
				},
				"the helper's own name, where it is code": {
					path: "a.ts",
					content: `const c = clsx("flex");`,
					values: keptAndDropped(["flex"], ["clsx"]),
				},
				// Slot maps nested in a variant's value and in a compound variant's class:
				// a slot's name is structure wherever the map stands.
				"tv's slot maps, in its variants and its compound variants": {
					path: "a.ts",
					content: `const v = tv({ slots: { root: "flex", icon: "size-4" }, variants: { size: { sm: { root: "p-1", icon: "size-3" } } }, compoundVariants: [{ size: "sm", class: { root: "gap-1" } }] });`,
					values: keptAndDropped(
						["flex", "size-4", "p-1", "size-3", "gap-1"],
						["root", "icon", "size", "sm", "slots", "variants", "compoundVariants"],
					),
				},
				// The variants object used to be read as one expression whose keys were
				// all structure, so `flex` inside `cn({ flex: on })` was a key to prune.
				"a class list value that is a helper call": {
					path: "a.ts",
					content: `const v = cva("p-2", { variants: { layout: { row: cn({ flex: on }, "gap-2") } } });`,
					values: keptAndDropped(["flex", "gap-2"], ["layout", "row"]),
				},
				// `cn({ flex: on })` writes `flex` as an object key, not a quoted literal.
				"a variant key a nested helper's object syntax writes": {
					path: "a.ts",
					content: `const v = cva({ variants: { flex: { true: cn({ flex: on }) } } });`,
					values: keptAndDropped(["flex"], ["true", "variants"]),
				},
				"a variant config in a .svelte <script>": {
					path: "a.svelte",
					content: `<script>\nconst v = cva("p-2", { variants: { size: { sm: "px-2" } } });\n</script>`,
					values: keptAndDropped(["p-2", "px-2"], ["cva", "variants", "size", "sm"]),
				},
			},
			(_case, row) => expectReading(row),
		);
	});

	// `disabled:opacity-50` is one class. Its text was read as code as well, where
	// `disabled:` is an object key, so `disabled` counted as a class the config
	// writes and the `disabled` variant key stayed in the build. A value's own
	// quotes are what tell a literal from code, so a backtick value reaches the
	// reader with its backticks: handed the bare text, `hover:`, `focus:` and `sm:`
	// read as keys too.
	describe("a variant prefix the config writes protects no key", () => {
		rows<ReadingRow>(
			[
				prefixed(
					`const b = cva("disabled:opacity-50 px-2", { variants: { disabled: { true: "pointer-events-none" } } });`,
					"disabled:opacity-50",
					"disabled",
				),
				prefixed(
					`const b = cva({ base: "disabled:opacity-50 px-2", variants: { disabled: { true: "pointer-events-none" } } });`,
					"disabled:opacity-50",
					"disabled",
				),
				prefixed(
					"const b = cva(`disabled:opacity-50 px-2`, { variants: { disabled: { true: 'pointer-events-none' } } });",
					"disabled:opacity-50",
					"disabled",
				),
				prefixed(
					`const b = tv({ slots: { root: "focus:ring-2" }, variants: { focus: { true: "ring" } } });`,
					"focus:ring-2",
					"focus",
				),
				prefixed(
					"const b = tv({ base: `hover:underline px-2`, variants: { hover: { true: 'z-10' } } });",
					"hover:underline",
					"hover",
				),
				prefixed(
					// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
					"const b = tv({ base: `hover:underline ${extra}`, variants: { hover: { true: 'z-10' } } });",
					"hover:underline",
					"hover",
				),
				prefixed(
					"const b = tv({ slots: { root: `sm:flex p-2` }, variants: { sm: { true: 'gap-1' } } });",
					"sm:flex",
					"sm",
				),
			],
			(_case, row) => expectReading(row),
		);
	});
});

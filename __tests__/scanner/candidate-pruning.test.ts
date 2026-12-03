/**
 * What a variant config gives the editor's reading (`extractClassCandidates`,
 * scanner/class-extraction.ts): its class lists, and none of its structure, unless
 * the file also writes the same token as a class elsewhere. Every row is read
 * through `expectReading` (./readings.ts), so each also proves value parity with
 * the build's reading (helpers/candidates.ts). The origin a kept class carries is
 * origins.test.ts's: here a kept value is read with any origin, a pruned one is
 * absent.
 */

import { describe } from "vitest";
import type { SourceExtractionInput } from "../../src/scanner/class-extraction.js";
import { expectReading, keptAndDropped, type ReadingRow } from "../helpers/candidates.js";
import { rows } from "../helpers/rows.js";

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------
// A variant config's keys are structure — the names of variants, values, slots
// — and only the config's own reader reads the config, so they are no classes
// unless the file also writes them as one. Each row: what is read, and what is not.

interface Pruning {
	readonly case: string;
	readonly input: SourceExtractionInput;
	/** Read, with any origin. */
	readonly kept: readonly string[];
	/** Absent: no candidate has it. */
	readonly pruned: readonly string[];
}

const PRUNING: readonly Pruning[] = [
	{
		case: "a structural key nothing quotes elsewhere",
		input: {
			path: "a.ts",
			content: `const v = cva("flex", { variants: { rounded: { yes: "rounded-lg" } } });`,
		},
		kept: ["flex", "rounded-lg"],
		pruned: ["rounded", "yes", "variants"],
	},
	{
		case: "a key quoted outside the call",
		input: {
			path: "a.tsx",
			content: `const v = cva("flex", { variants: { rounded: { yes: "rounded-lg" } } });\nconst el = <div className="rounded" />;`,
		},
		kept: ["rounded", "rounded-lg"],
		pruned: ["yes"],
	},
	{
		case: "a key a className elsewhere uses, beside an unquoted default",
		input: {
			path: "a.tsx",
			content: `const chip = tv({ variants: { rounded: { true: "rounded-full" } }, defaultVariants: { rounded: true } });\nexport const Tag = () => <span className="rounded border" />;`,
		},
		kept: ["rounded", "rounded-full", "border"],
		pruned: ["variants", "defaultVariants", "true"],
	},
	{
		case: "keys the config also writes as classes, which are the values' classes",
		input: {
			path: "a.tsx",
			content: `export const box = cva("p-2", { variants: { hidden: { true: "hidden" }, truncate: { true: "truncate" }, layout: { flex: "flex gap-2", grid: "grid gap-4" } }, defaultVariants: { layout: "flex" } });`,
		},
		kept: ["p-2", "hidden", "truncate", "flex", "grid", "gap-2", "gap-4"],
		pruned: ["layout", "true", "variants", "defaultVariants"],
	},
	{
		case: "tv's base, slots and variants",
		input: {
			path: "a.tsx",
			content: `export const bar = tv({ base: "p-2", slots: { icon: "icon size-4" }, variants: { sticky: { true: "sticky top-0" } } });`,
		},
		kept: ["p-2", "icon", "size-4", "sticky", "top-0"],
		pruned: ["base", "slots", "variants", "true"],
	},
	{
		case: "a key the base classes before the config write",
		input: {
			path: "a.tsx",
			content: `const box = cva("relative", { variants: { relative: { yes: "z-10" } } });`,
		},
		kept: ["relative", "z-10"],
		pruned: ["yes"],
	},
	{
		case: "quoted keys, even where the config writes classes",
		input: {
			path: "a.tsx",
			content: `const button = cva("inline-flex", { variants: { size: { sm: "h-8", "icon-sm": "size-8", "icon-lg": \`size-10\` } }, compoundVariants: [{ size: "icon-sm", class: "rounded-full" }] });`,
		},
		kept: ["inline-flex", "h-8", "size-8", "size-10", "rounded-full"],
		pruned: ["size", "sm", "icon-sm", "icon-lg"],
	},
	{
		case: "values a default and a compound variant name",
		input: {
			path: "a.tsx",
			content: `const button = cva("inline-flex items-center", { variants: { intent: { primary: "bg-red-500 text-white", secondary: "border border-red-500" } }, defaultVariants: { intent: "primary" }, compoundVariants: [{ intent: "secondary", class: "hover:bg-red-50" }] });`,
		},
		kept: [
			"inline-flex",
			"items-center",
			"bg-red-500",
			"text-white",
			"border",
			"border-red-500",
			"hover:bg-red-50",
		],
		pruned: ["primary", "secondary", "intent"],
	},
	{
		case: "a value only a default variant quotes",
		input: {
			path: "a.tsx",
			content: `const button = cva("inline-flex", { variants: { intent: { primary: "bg-red-500" } }, defaultVariants: { intent: "primary" } });`,
		},
		kept: ["inline-flex", "bg-red-500"],
		pruned: ["intent", "primary"],
	},
	{
		// The tail of a template that never closes still quotes `rounded`.
		case: "a key an unterminated template's tail quotes",
		input: {
			path: "a.tsx",
			content:
				'const chip = tv({ variants: { rounded: { true: "rounded-full" } } });\nconst s = `rounded',
		},
		kept: ["rounded", "rounded-full"],
		pruned: ["variants"],
	},
	{
		case: "the helper's own name, where it is code",
		input: { path: "a.ts", content: `const c = clsx("flex");` },
		kept: ["flex"],
		pruned: ["clsx"],
	},
];

// `disabled:opacity-50` is one class. Its text was read as code as well, where
// `disabled:` is an object key, so `disabled` counted as a class the config
// writes and the `disabled` variant key stayed in the build. A value's own
// quotes are what tell a literal from code, so a backtick value reaches the
// reader with its backticks: handed the bare text, `hover:`, `focus:` and `sm:`
// read as keys too.
interface Prefixed {
	readonly content: string;
	/** The class the config writes with the prefix. */
	readonly written: string;
	/** The variant key of the prefix's name, which stays structure. */
	readonly key: string;
}

const PREFIXED: readonly Prefixed[] = [
	{
		content: `const b = cva("disabled:opacity-50 px-2", { variants: { disabled: { true: "pointer-events-none" } } });`,
		written: "disabled:opacity-50",
		key: "disabled",
	},
	{
		content: `const b = cva({ base: "disabled:opacity-50 px-2", variants: { disabled: { true: "pointer-events-none" } } });`,
		written: "disabled:opacity-50",
		key: "disabled",
	},
	{
		content:
			"const b = cva(`disabled:opacity-50 px-2`, { variants: { disabled: { true: 'pointer-events-none' } } });",
		written: "disabled:opacity-50",
		key: "disabled",
	},
	{
		content: `const b = tv({ slots: { root: "focus:ring-2" }, variants: { focus: { true: "ring" } } });`,
		written: "focus:ring-2",
		key: "focus",
	},
	{
		content:
			"const b = tv({ base: `hover:underline px-2`, variants: { hover: { true: 'z-10' } } });",
		written: "hover:underline",
		key: "hover",
	},
	{
		content:
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
			"const b = tv({ base: `hover:underline ${extra}`, variants: { hover: { true: 'z-10' } } });",
		written: "hover:underline",
		key: "hover",
	},
	{
		content:
			"const b = tv({ slots: { root: `sm:flex p-2` }, variants: { sm: { true: 'gap-1' } } });",
		written: "sm:flex",
		key: "sm",
	},
];

describe("a variant config's structure", () => {
	describe("reads and leaves", () => {
		rows<ReadingRow>(
			PRUNING.map(
				({ case: name, input, kept, pruned }) =>
					[name, { ...input, values: keptAndDropped(kept, pruned) }] as const,
			),
			(_case, row) => expectReading(row),
		);
	});

	describe("a variant prefix the config writes protects no key", () => {
		rows<ReadingRow>(
			PREFIXED.map(
				({ content, written, key }) =>
					[content, { path: "a.tsx", content, values: keptAndDropped([written], [key]) }] as const,
			),
			(_case, row) => expectReading(row),
		);
	});
});

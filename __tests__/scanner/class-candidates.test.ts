/**
 * The editor's reading of a file (`extractClassCandidates`,
 * scanner/class-extraction.ts): every candidate, with its span, its call and
 * its list, read through `candidatesOf`, so each case also proves value parity
 * with the build's reading and the span contract (helpers/candidates.ts).
 */

import { describe, expect, test } from "vitest";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import {
	assignments,
	byValue,
	candidatesOf,
	DIALECTS,
	pastLineLimit,
	readFile,
} from "../helpers/candidates.js";

// ---------------------------------------------------------------------------
// Value parity + span invariants across file types
// ---------------------------------------------------------------------------

describe("extractClassCandidates parity with extractClassesFromSource", () => {
	// Each file is held to both by candidatesOf, which is the whole assertion.
	test.each([
		[
			"HTML document",
			"index.html",
			`<!doctype html>
<div class="flex px-4 gap-2">
	<p class="text-lg hover:text-red-500">hi</p>
	<span class="w-[37rem] bg-(--brand) data-[state=open]:opacity-100">x</span>
</div>`,
		],
		[
			"JSX with attributes, helpers, template literals, object keys",
			"App.tsx",
			`import clsx from "clsx";
export function App({ active }) {
	const cls = clsx("px-2 py-1", active && "bg-blue-500", {
		"rounded-lg shadow-md": active,
		underline: !active,
	});
	return (
		<div className={\`flex gap-4 \${active ? "items-center" : "items-start"}\`}>
			<button className={cls} tw="font-bold">ok</button>
		</div>
	);
}`,
		],
		[
			"cva config with variants, compoundVariants, slots",
			"button.ts",
			`const button = cva("inline-flex items-center", {
	variants: {
		intent: { primary: "bg-blue-500 text-white", ghost: "bg-transparent" },
		size: { sm: "px-2 text-sm", lg: ["px-6", "text-lg"] },
	},
	compoundVariants: [{ intent: "primary", size: "lg", class: "shadow-lg" }],
	defaultVariants: { intent: "primary", size: "sm" },
});`,
		],
		[
			"Vue single file component",
			"Widget.vue",
			`<template>
	<div class="flex flex-col" :class="{ 'bg-red-100 border-red-500': hasError }">x</div>
</template>`,
		],
		[
			"Svelte class directives",
			"Widget.svelte",
			`<div class="grid gap-2" class:opacity-50={dim}>y</div>`,
		],
		[
			"Astro markup, class:list, and frontmatter helpers",
			"Page.astro",
			`---
const extra = clsx("text-lg", cond && "font-bold");
---
<div class="flex gap-4" class:list={["shadow-md", extra, { underline: on }]}>x</div>`,
		],
		[
			"variants, arbitrary values, important, negatives",
			"kitchen.html",
			`<div class="hover:text-red-500 sm:hover:bg-gray-700 -translate-x-2 p-[13px]! [color:red]"></div>`,
		],
		[
			"safelist calls in plain js",
			"icons.js",
			`const base = safelist("stroke-cap-round", "stroke-join-round");
const flipped = safelist(base, "-scale-x-100");`,
		],
	])("%s", (_case, path, content) => {
		candidatesOf({ path, content });
	});

	test("markdown and unknown file types fall back to the plain scan", () => {
		candidatesOf({
			path: "notes.md",
			content: `Use \`flex items-center\` for rows.`,
		});
		candidatesOf({ content: `class="px-8 underline"` });
	});

	test("empty and classless content", () => {
		expect(candidatesOf({ content: "" })).toEqual([]);
		candidatesOf({ path: "a.ts", content: "const x = 1 + 2;\n" });
	});
});

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

describe("candidate positions", () => {
	test("plain attribute tokens carry exact spans", () => {
		const content = `<div class="flex px-4">x</div>`;
		const candidates = candidatesOf({ path: "a.html", content });
		expect(byValue(candidates, "flex").start).toBe(content.indexOf("flex"));
		const px4 = byValue(candidates, "px-4");
		expect(px4.start).toBe(content.indexOf("px-4"));
	});

	test("candidates after a dropped over-long line keep correct offsets", () => {
		const longLine = `const blob = "${pastLineLimit()}";`;
		const content = `<div class="flex"></div>\n${longLine}\n<div class="px-6"></div>`;
		const candidates = candidatesOf({ path: "a.html", content });
		expect(byValue(candidates, "px-6").start).toBe(content.lastIndexOf("px-6"));
		// The over-long line's contents are not scanned.
		expect(
			candidates.some(
				(c) =>
					c.start > content.indexOf(longLine) &&
					c.end < content.indexOf(longLine) + longLine.length,
			),
		).toBe(false);
	});

	test("quoted attribute candidates on an over-long line keep offsets and origin", () => {
		// The whole-file scan drops the line, so these candidates exist purely
		// through the attribute collector's quoted-value tokenization — offsets
		// must still map into the original source, with attribute origin.
		const content = `<path d="${pastLineLimit()}" class="px-6 hover:gap-2"/>`;
		const candidates = candidatesOf({ path: "a.html", content });
		expect(byValue(candidates, "px-6").origin).toBe("attribute");
		expect(byValue(candidates, "hover:gap-2").start).toBe(content.indexOf("hover:gap-2"));
	});

	test("template literal chunks around interpolations keep offsets", () => {
		const content = `const c = \`flex gap-2 \${active ? "underline" : ""} px-3\`;`;
		// candidatesOf holds every span to the text it covers.
		expect(candidatesOf({ path: "a.ts", content }).map((c) => c.value)).toEqual(
			expect.arrayContaining(["flex", "gap-2", "underline", "px-3"]),
		);
	});

	test("child variants, percentages, a second slash and camelCase properties carry exact spans", () => {
		const values = [
			"*:py-2",
			"hover:**:underline",
			"from-10%",
			"bg-red-500/50%",
			"text-fluid-sm/3xl/7",
			"w-(--sidebarWidth)",
		];
		for (const [name, { path, classList, origin }] of Object.entries(DIALECTS)) {
			const input = { path, content: classList(`p-1 ${values.join(" ")} m-1`) };
			const candidates = candidatesOf(input);
			for (const value of values) {
				const candidate = byValue(candidates, value);
				expect(candidate.start, `${name}: ${value}`).toBe(input.content.indexOf(value));
				expect(candidate.origin, `${name}: ${value}`).toBe(origin);
			}
		}
	});

	test("candidates are sorted by position", () => {
		const content = `<div class="z-10 flex px-2">x</div>`;
		const candidates = candidatesOf({ path: "a.html", content });
		const starts = candidates.map((c) => c.start);
		expect(starts).toEqual([...starts].sort((a, b) => a - b));
	});
});

describe("candidate call ids", () => {
	/** `values` in `content` at `path`, each as `value: origin helper #call` (./readings.ts). */
	const callsOf = (path: string, content: string, values: readonly string[]): string[] =>
		assignments(candidatesOf({ path, content }), values);

	test("tokens in one call share an id; separate calls get distinct ids", () => {
		const content = `const a = ri("px-2 px-4");\nconst b = clsx("mt-1");`;
		expect(callsOf("a.ts", content, ["px-2", "px-4", "mt-1"])).toEqual([
			"px-2: helper ri #0",
			"px-4: helper ri #0",
			"mt-1: helper clsx #1",
		]);
	});

	test("a class helper nested in another one belongs to the outer call", () => {
		const content = `<div className={cn("flex", clsx("underline"))} />`;
		expect(callsOf("a.tsx", content, ["flex", "underline"])).toEqual([
			"flex: helper cn #0",
			"underline: helper cn #0",
		]);
	});

	test("a class helper inside a cva config gets its own id", () => {
		const content = `const v = cva("inline-flex", { variants: { s: { sm: cn("px-2") } } });`;
		expect(callsOf("a.ts", content, ["inline-flex", "px-2"])).toEqual([
			"inline-flex: helper cva #0",
			"px-2: helper cn #1",
		]);
	});

	test("attribute candidates carry no call id", () => {
		expect(callsOf("a.html", `<div class="flex px-2">`, ["flex", "px-2"])).toEqual([
			"flex: attribute",
			"px-2: attribute",
		]);
	});

	test("every class list of a cva config shares the call's id and origin", () => {
		// The `.tsx` object-key pass read the `class:` of a compound entry as an
		// attribute context as wide as the helper's own reading of it, and the
		// earlier mark won: `rounded-full` reported an attribute origin and no
		// call id, so the editor could not group it with the rest of the call.
		const content = `const v = cva("inline-flex", { variants: { size: { sm: "h-8" } }, compoundVariants: [{ class: "rounded-full" }] });`;
		expect(callsOf("a.tsx", content, ["inline-flex", "h-8", "rounded-full"])).toEqual([
			"inline-flex: helper cva #0",
			"h-8: helper cva #0",
			"rounded-full: helper cva #0",
		]);
	});

	test("an object key outside every call is still an attribute context", () => {
		const content = `const props = { className: "flex" }; const v = cva({ base: "p-2" });`;
		expect(callsOf("a.tsx", content, ["flex", "p-2"])).toEqual([
			"flex: attribute",
			"p-2: helper cva #0",
		]);
	});

	test("safelist calls carry per-call ids", () => {
		const content = `safelist("bg-theme-500 text-theme-50");\nsafelist("mt-2");`;
		expect(callsOf("lib.js", content, ["bg-theme-500", "text-theme-50", "mt-2"])).toEqual([
			"bg-theme-500: safelist safelist #0",
			"text-theme-50: safelist safelist #0",
			"mt-2: safelist safelist #1",
		]);
	});
});

// ---------------------------------------------------------------------------
// Class-list text is not code
// ---------------------------------------------------------------------------
// A colon in a class list separates a variant from its utility. Only in code is
// it an object key, so the key pass reads code alone: never the text of a
// string or template literal, nor a comment. It used to read both, and every
// variant prefix came back as a candidate of its own — `hover` out of
// `"hover:bg-red-500"` — with the class's origin.

describe("variant prefixes are not candidates", () => {
	test.each([
		["a.tsx", `<div className="hover:bg-red-500 flex" />`, ["hover:bg-red-500", "flex"]],
		[
			"a.tsx",
			`const o = { className: "sm:hover:focus:flex p-4" };`,
			["sm:hover:focus:flex", "p-4"],
		],
		[
			"a.tsx",
			`cn("group-hover/item:underline", on && "md:grid")`,
			["group-hover/item:underline", "md:grid"],
		],
		["a.tsx", `cn(\`hover:{px-2 py-1} $\{on ? 'md:flex' : ''}\`)`, ["md:flex"]],
		["a.svelte", `<div class="hover:bg-red-500 flex"></div>`, ["hover:bg-red-500", "flex"]],
		["a.astro", `<div class:list="hover:bg-red-500 flex"></div>`, ["hover:bg-red-500", "flex"]],
		[
			"a.vue",
			`<template><div :class="['hover:bg-red-500', { 'md:flex': on }]"></div></template>`,
			["hover:bg-red-500", "md:flex"],
		],
	] as const)("no class list yields its prefixes in %s: %s", (path, content, expected) => {
		const candidates = candidatesOf({ path, content });
		expect(candidates.filter((c) => c.origin !== "plain").map((c) => c.value)).toEqual(expected);
	});
});

describe("candidate lists", () => {
	/** The text of each candidate's list, by value, or null where it has none: the classes are matched, what else the scan reads is not. */
	const listsOf = (path: string, content: string) =>
		Object.fromEntries(
			candidatesOf({ path, content }).map((c) => [
				c.value,
				c.list ? content.slice(c.list.start, c.list.end) : null,
			]),
		);

	test.each([
		[
			"one attribute value",
			"a.html",
			`<div class=" flex px-2 ">`,
			{ flex: "flex px-2", "px-2": "flex px-2" },
		],
		[
			"two attributes",
			"a.html",
			`<i class="p-2"></i><b class="p-4"></b>`,
			{ "p-2": "p-2", "p-4": "p-4" },
		],
		[
			"a helper's separate arguments",
			"a.ts",
			`ri("px-2", "px-4 py-1");`,
			{ "px-2": "px-2", "px-4": "px-4 py-1", "py-1": "px-4 py-1" },
		],
		[
			"a ternary's two branches",
			"a.tsx",
			`<div className={on ? "px-2" : "px-4"} />`,
			{ "px-2": "px-2", "px-4": "px-4" },
		],
		[
			"a template literal's runs, each its own",
			"a.ts",
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
			"cn(`p-2 ${x} m-1`);",
			{ "p-2": "p-2", "m-1": "m-1" },
		],
		[
			"the classes around a brace group, which it holds no class of",
			"a.html",
			`<div class="px-2 hover:{underline} px-4">`,
			{
				"px-2": "px-2 hover:{underline} px-4",
				"px-4": "px-2 hover:{underline} px-4",
			},
		],
	] as const)("%s", (_name, path, content, expected) => {
		expect(listsOf(path, content)).toMatchObject(expected);
	});

	test("a candidate only the whole-file scan found has none", () => {
		const candidates = candidatesOf({ path: "a.ts", content: 'const mode = "flex";' });
		expect(byValue(candidates, "flex").list).toBeUndefined();
		expect(byValue(candidates, "flex").origin).toBe("plain");
	});
});

describe("a brace group in a class list", () => {
	/**
	 * The classes `classes` holds in a class attribute, one per place — what a
	 * host gates an edit on (`authoredCandidates`) — each as `value@written`.
	 * Whatever the group holds, the build's reading and the editor's agree.
	 */
	const authored = (classes: string): string[] => {
		const input = { path: "a.html", content: `<div class="${classes}">` };
		readFile(input);
		return authoredCandidates(input).map(
			({ value, start, end }) => `${value}@${input.content.slice(start, end)}`,
		);
	};

	// A class beside a group keeps its own span, and no word of the group is a
	// candidate, whatever marks it. The classes `@apply` writes in a group are
	// __tests__/editor/apply-statements.test.ts's.
	test.each([
		["a group", "hover:{p-4 p-2}", []],
		["a group and what follows", "hover:{p-4 p-2} m-1", ["m-1@m-1"]],
		["what comes before a group", "m-1 hover:{p-4 p-2}", ["m-1@m-1"]],
		["a nested group", "sm:{hover:{p-1 p-2} m-1} gap-1", ["gap-1@gap-1"]],
		["its `!`, which it takes with it", "hover:{p-4 p-2}! m-1", ["m-1@m-1"]],
		["a second `!`, which is no class", "hover:{p-4 p-2}!! m-1", ["m-1@m-1"]],
		["a `!` before it, which is no syntax", "!hover:{p-4 p-2} m-1", ["m-1@m-1"]],
		["a bracket in its prefix", "data-[state=open]:{p-2 m-2} p-1", ["p-1@p-1"]],
		["a named group in its prefix", "group-hover/item:{p-2 m-2} p-1", ["p-1@p-1"]],
		["a child variant in its prefix", "*:{p-2 m-2} p-1", ["p-1@p-1"]],
		// Not one: a `{` no colon runs into, and the parenthesised form, `@apply`'s.
		["a `!` before the brace", "hover:!{p-4 p-2}", ["hover@hover", "p-4@p-4", "p-2@p-2"]],
		["the parenthesised form", "hover:(p-4 p-2)!", ["hover@hover", "p-4@p-4", "p-2@p-2"]],
		// A value's bracket is the value's, so nothing in it opens a group.
		["a `:{` in a value", "content-[':{a_b}']", ["content-[':{a_b}']@content-[':{a_b}']"]],
	])("%s: %s", (_name, classes, expected) => {
		expect(authored(classes)).toEqual(expected);
	});
});

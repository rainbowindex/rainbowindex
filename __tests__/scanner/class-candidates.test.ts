/**
 * The editor's reading of a file (`extractClassCandidates`,
 * scanner/class-extraction.ts): every candidate, with its span, its call and
 * its list, read through `candidatesOf`, so each case also proves value parity
 * with the build's reading and the span contract (helpers/engine/candidates.ts).
 */

import { describe, expect, test } from "vitest";
import {
	assignments,
	byValue,
	candidatesOf,
	EACH_DIALECT,
	expectReading,
	pastLineLimit,
} from "../helpers/engine/candidates.js";
import { rows } from "../helpers/kit/rows.js";

// ---------------------------------------------------------------------------
// Value parity + span invariants across file types
// ---------------------------------------------------------------------------

describe("extractClassCandidates parity with extractClassesFromSource", () => {
	// Each file is held to both by candidatesOf, which is the whole assertion:
	// whole files, each mixing constructs no other suite writes together.
	rows(
		[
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
				"variants, arbitrary values, important, negatives",
				"kitchen.html",
				`<div class="hover:text-red-500 sm:hover:bg-gray-700 -translate-x-2 p-[13px]! [color:red]"></div>`,
			],
		].map(([name, path, content]) => [name, { path, content }] as const),
		(_case, input) => {
			candidatesOf(input);
		},
	);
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
		// The reading holds every span to the text it covers.
		expectReading({
			path: "a.ts",
			content: `const c = \`flex gap-2 \${active ? "underline" : ""} px-3\`;`,
			values: { flex: "read", "gap-2": "read", underline: "read", "px-3": "read" },
		});
	});

	describe("child variants, percentages, a second slash and camelCase properties carry exact spans in", () => {
		rows(EACH_DIALECT, (_name, { path, classList, origin }) => {
			const values = [
				"*:py-2",
				"hover:**:underline",
				"from-10%",
				"bg-red-500/50%",
				"text-fluid-sm/3xl/7",
				"w-(--sidebarWidth)",
			];
			const input = { path, content: classList(`p-1 ${values.join(" ")} m-1`) };
			const candidates = candidatesOf(input);
			for (const value of values) {
				const candidate = byValue(candidates, value);
				expect(candidate.start, value).toBe(input.content.indexOf(value));
				expect(candidate.origin, value).toBe(origin);
			}
		});
	});

	test("candidates are sorted by position", () => {
		const content = `<div class="z-10 flex px-2">x</div>`;
		const candidates = candidatesOf({ path: "a.html", content });
		const starts = candidates.map((c) => c.start);
		expect(starts).toEqual([...starts].sort((a, b) => a - b));
	});
});

describe("candidate call ids", () => {
	/** `values` in `content` at `path`, each as `value: origin helper #call` (`assignments`, helpers/engine/candidates.ts). */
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
	rows(
		(
			[
				["a.tsx", `<div className="hover:bg-red-500 flex" />`, ["hover:bg-red-500", "flex"]],
				[
					"a.tsx",
					`const a = <div className="sm:hover:focus:flex group-hover/item:underline p-4" />;`,
					["sm:hover:focus:flex", "group-hover/item:underline", "p-4"],
				],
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
			] as const
		).map(
			([path, content, expected]) =>
				[
					`no class list yields its prefixes in ${path}: ${content}`,
					{ path, content, expected },
				] as const,
		),
		(_case, { path, content, expected }) => {
			const candidates = candidatesOf({ path, content });
			expect(candidates.filter((c) => c.origin !== "plain").map((c) => c.value)).toEqual(expected);
		},
	);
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

	rows(
		(
			[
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
			] as const
		).map(([name, path, content, expected]) => [name, { path, content, expected }] as const),
		(_name, { path, content, expected }) => {
			expect(listsOf(path, content)).toMatchObject(expected);
		},
	);

	test("a candidate only the whole-file scan found has none", () => {
		const candidates = candidatesOf({ path: "a.ts", content: 'const mode = "flex";' });
		expect(byValue(candidates, "flex").list).toBeUndefined();
		expect(byValue(candidates, "flex").origin).toBe("plain");
	});
});

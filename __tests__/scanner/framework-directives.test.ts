import { describe, expect, test } from "vitest";
import {
	byValue,
	candidatesOf,
	classesOf,
	expectReading,
	keptAndDropped,
	type ReadingRow,
	readFile,
	readings,
} from "../helpers/engine/candidates.js";
import { readRules } from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { rows } from "../helpers/kit/rows.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";

/** The selector of every rule `css` holds, at any depth. */
const selectorsIn = (css: string): string[] => readRules(css).map(({ selector }) => selector);

// ---------------------------------------------------------------------------
// Framework directive attributes are syntax, not variants
// ---------------------------------------------------------------------------
// `class:hidden={!open}` (Svelte), `client:visible` and `is:inline` (Astro),
// `x-bind:hidden` / `v-bind:hidden` (Alpine, Vue) and `@update:visible` (Vue)
// all read as a variant plus a utility to the token grammar. The utility half
// resolves, so the engine reported the namespace as an unknown variant on every
// build of every file — and RI-1004's advice, "register it with `@custom client
// { … }`", is wrong for standard framework syntax.
//
// Gating RI-1004 on authored classes instead, the way RI-1002 is gated, would
// hide a real variant typo in markup: `hoverr:flex` in a `class=` attribute is
// scanned, not authored. Naming the namespaces keeps the warning where it
// belongs.

const DIRECTIVE_SOURCES = [
	["/tmp/src/a.svelte", `<div class:hidden={!open} class:underline={open}>x</div>`, ["class"]],
	[
		"/tmp/src/b.svelte",
		`<div on:click={go} use:action transition:fade>q</div>`,
		["on", "use", "transition"],
	],
	["/tmp/src/c.svelte", `<input bind:value={name} class="p-2" />`, ["bind"]],
	[
		"/tmp/src/d.astro",
		`<Counter client:visible />\n<script is:inline>const a = 1;</script>`,
		["client", "is"],
	],
	["/tmp/src/e.astro", `<div set:html={body} define:vars={{ x }}>z</div>`, ["set", "define"]],
	[
		"/tmp/src/f.html",
		`<div x-bind:hidden="a" v-bind:hidden="b" x-transition:enter="p-2"></div>`,
		["x-bind", "v-bind", "x-transition"],
	],
	[
		"/tmp/src/g.vue",
		`<template><Dialog @update:visible="v" @update:hidden="h" /></template>`,
		["@update"],
	],
] as const;

describe("framework directive namespaces", () => {
	describe("no directive attribute leaves a variant-shaped token behind in", () => {
		rows(
			DIRECTIVE_SOURCES.map(
				([path, content, namespaces]) => [path, { content, namespaces }] as const,
			),
			(path, { content, namespaces }) => {
				const classes = classesOf({ path, content });
				for (const namespace of namespaces) {
					expect(
						classes.filter((cls) => cls.startsWith(`${namespace}:`)),
						namespace,
					).toEqual([]);
				}
			},
		);
	});

	test("a class list inside a directive value is still read", () => {
		// The namespace is dropped, not the payload: Alpine's transition classes
		// sit in a quoted value the token scan reads, and the `class=` attribute
		// beside a `bind:` directive is untouched.
		expect(
			readFile({
				path: "/tmp/src/f.html",
				content: `<div x-transition:enter="p-2 duration-100"></div>`,
			}).classes,
		).toEqual(new Set(["p-2", "duration-100"]));
		expectReading({
			path: "/tmp/src/c.svelte",
			content: `<input bind:value={name} class="p-2" />`,
			values: { "p-2": "attribute" },
		});
	});

	test("a directive namespace warns no RI-1004, and a real typo in markup still does", async () => {
		const sources: Array<{ path: string; content: string }> = DIRECTIVE_SOURCES.map(
			([path, content]) => ({ path, content }),
		);
		sources.push({ path: "/tmp/src/typo.html", content: `<div class="hoverr:flex"></div>` });
		const result = await compileStylesheet("", [], { sources });
		expect(withCode(result, "RI-1004")).toEqual([
			expect.stringContaining('"hoverr" in "hoverr:flex"'),
		]);
	});

	test("a container variant is not read as a directive namespace", () => {
		// `@sm:` and `@container/main:` are RI's own variants, so the `@` case
		// cannot be recognized by name. What separates Vue's `@update:visible=` is
		// the `=`: an event name is an attribute name.
		expectReading({
			path: "/tmp/src/h.html",
			content: `<div class="@sm:flex @md:hidden @container/main:block"></div>`,
			values: { "@sm:flex": "read", "@md:hidden": "read", "@container/main:block": "read" },
		});
	});

	// The skip is the whole-file scan's: it never asks whether the project
	// declared a variant of that name, and `@custom use { … }` / `@custom on
	// { … }` are names a project may take. Inside a class list the token is a
	// class by position — no framework writes `client:visible` there — so the
	// classes below have to reach the compiler, which resolves them.
	describe("a project's own @custom variant of a namespace name survives a class list", () => {
		const WRITTEN: Readonly<Record<string, ReadingRow>> = {
			"in a class attribute": {
				path: "/tmp/src/a.html",
				content: `<div class="use:flex on:flex x-ray:flex"></div>`,
				values: { "use:flex": "read", "on:flex": "read", "x-ray:flex": "read" },
			},
			"in a safelist() call": {
				path: "/tmp/src/b.ts",
				content: `safelist("use:grid on:grid")`,
				values: { "use:grid": "read", "on:grid": "read" },
			},
		};

		readings(WRITTEN);

		test("and reaches the compiler, which resolves it", async () => {
			const css =
				"@custom use { &:hover { @slot; } }\n@custom on { &:focus { @slot; } }\n@custom x-ray { &:active { @slot; } }\n";
			const sources = Object.values(WRITTEN).map(({ path, content }) => ({ path, content }));
			const result = await compileStylesheet(css, [], { sources });
			expect(selectorsIn(result.css)).toEqual(
				expect.arrayContaining([
					".use\\:flex:hover",
					".on\\:flex:focus",
					".x-ray\\:flex:active",
					".use\\:grid:hover",
				]),
			);
			expect(result.codes).not.toContain("RI-1004");
		});
	});

	test("an arbitrary variant keeps its own colon", () => {
		// The namespace test reads the first variant segment, and a bracketed or
		// named-group segment is an RI shape, never an attribute name.
		expectReading({
			path: "/tmp/src/i.html",
			content: `<div class="[&[data-on]]:flex group-hover/item:underline data-[state=on]:p-2"></div>`,
			values: {
				"[&[data-on]]:flex": "read",
				"group-hover/item:underline": "read",
				"data-[state=on]:p-2": "read",
			},
		});
	});
});

/**
 * Svelte's `class:name={on}` names a class, read in the name characters the
 * token grammar reads a class in (css/names.ts) — `.` included. The token scan
 * skips the attribute as framework syntax, so the directive's own reader is the
 * only one: a name it cut short was a class nobody wrote, and the one written
 * was never collected.
 */
describe("Svelte's class: directive names a whole utility", () => {
	test("a dotted utility name is not truncated", async () => {
		const input = {
			path: "/tmp/src/Dot.svelte",
			content: `<div class:p-0.5={x} class:mt-1.5={x}>y</div>`,
		};
		// The truncated names were classes nobody wrote, and they compiled.
		expectReading({ ...input, values: keptAndDropped(["p-0.5", "mt-1.5"], ["p-0", "mt-1"]) });

		const selectors = selectorsIn((await compileStylesheet("", [], { sources: [input] })).css);
		expect(selectors).toContain(".p-0\\.5");
		expect(selectors).not.toContain(".p-0");
	});

	test("a name past ASCII is not truncated", () => {
		expectReading({
			path: "/tmp/src/App.svelte",
			content: `<i class:animate-ふわっ={on} />`,
			values: keptAndDropped(["animate-ふわっ"], ["animate-"]),
		});
	});

	test("the candidate span covers the name the author wrote", () => {
		// The extension acts on spans: a span one character short of the name
		// renames the wrong text. candidatesOf holds the span to the text it covers.
		const content = `<div class:p-0.5={x}>y</div>`;
		const candidates = candidatesOf({ path: "/tmp/src/Dot.svelte", content });
		expect(candidates.filter((candidate) => candidate.value === "p-0.5")).toHaveLength(1);
		expect(byValue(candidates, "p-0.5").origin).toBe("attribute");
	});
});

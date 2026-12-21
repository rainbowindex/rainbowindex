/**
 * The `@apply` pass's caches (integrations/postcss/apply.ts): a class is
 * resolved once per theme and expanded every time it is listed, and a cached
 * answer has to be indistinguishable from a cold one — the same declarations,
 * in nodes of the rule's own, and the same warnings for every occurrence.
 */

import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/engine/apply.js";
import { readRules, ruleBody } from "../helpers/engine/compiled-css.js";
import { expectInOrder } from "../helpers/kit/order.js";
import { shippedDefaults, themeOf } from "../helpers/engine/theme.js";
import {
	applyEntry,
	CYCLE,
	circularApply,
	markupRuleBody,
	scalesTheme,
	unknownInApply,
} from "./kit.js";

describe("a class listed in several rules", () => {
	it("expands in each, with its variant rule right after its own", async () => {
		const background = "@color { background: oklch(0.978 0 0) / oklch(0.182 0 0); }";
		const { css, codes } = await applyEntry(`${background}
@slot header { color: red; }
.a { @apply flex px-4 bg-background; }
.b { @apply flex px-4 hover:flex; }
.c { @apply flex nosuchutility; }
.d { @apply nosuchutility px-4; }`);
		// A memo that cached PostCSS nodes would reparent the declarations out of
		// the earlier rules into the last one. Each rule holds what markup
		// compiles its classes to, in cascade order.
		const theme = scalesTheme(background);
		expect(ruleBody(css, ".a")).toBe(markupRuleBody(["flex", "bg-background", "px-4"], theme));
		expect(ruleBody(css, ".b")).toBe(markupRuleBody(["flex", "px-4"], theme));
		expect(ruleBody(css, ".b:hover")).toBe(markupRuleBody("flex", theme));
		expect(ruleBody(css, ".c")).toBe(markupRuleBody("flex", theme));
		expect(ruleBody(css, ".d")).toBe(markupRuleBody("px-4", theme));
		expectInOrder(css, [".b {", ".b:hover", ".c {"]);
		// The generated sections precede the user CSS, and the walks that run
		// before they are prepended still see the user's tree: the standalone
		// @slot is reported and dropped, the unknown utility reported.
		expectInOrder(css, [":root", ".a {"]);
		expect(css).not.toContain("@slot");
		expect(codes).toEqual(["RI-1005", "RI-1037"]);
	});

	it("replays its warning for every occurrence the pass reads", () => {
		expect(applyTo(".x { @apply nope; }\n.y { @apply nope; }").warnings).toEqual([
			unknownInApply("nope"),
			unknownInApply("nope"),
		]);
	});

	it("gives every rule declaration nodes of its own", () => {
		const { css, warnings } = applyTo(
			".x { @apply px-8 hover:flex; }\n.y { @apply px-8 hover:flex; }\n.z { @apply px-8; }",
		);
		expect(warnings).toEqual([]);
		for (const selector of [".x", ".y", ".z"]) {
			expect(ruleBody(css, selector), selector).toBe(markupRuleBody("px-8"));
		}
		expect(readRules(css).map(({ selector }) => selector)).toEqual([
			".x",
			".x:hover",
			".y",
			".y:hover",
			".z",
		]);
		for (const selector of [".x:hover", ".y:hover"]) {
			expect(ruleBody(css, selector), selector).toBe(markupRuleBody("flex"));
		}
	});
});

describe("the cache kept across rebuilds", () => {
	it("repeats the same output and warnings on a rerun with the same theme", () => {
		const theme = themeOf(CYCLE);
		const css = ".x { @apply flex nope one hover:px-4; }";
		const first = applyTo(css, theme);
		// The second run is served from the theme-keyed cache — expansion and
		// per-occurrence warning replay must be indistinguishable from a cold run.
		const second = applyTo(css, theme);
		expect(second.css).toBe(first.css);
		expect(second.warnings).toEqual(first.warnings);
		expect(ruleBody(first.css, ".x")).toContain(markupRuleBody("flex", theme));
		expect(first.warnings).toEqual([unknownInApply("nope"), circularApply("one")]);
	});

	it("replays a body's warnings to a class first seen on a later rebuild", () => {
		const theme = themeOf(CYCLE);
		applyTo(".a { @apply one; }", theme);
		// "hover:one" is a fresh cache entry hitting an already-walked utility —
		// the cached walk warnings must reach it, or a rebuild that drops ".a"
		// would silently lose the circularity diagnostic.
		expect(applyTo(".b { @apply hover:one; }", theme).warnings).toEqual([circularApply("one")]);
	});

	it("is not reused for another theme", () => {
		const red = themeOf("@utility tab { color: red; }");
		const blue = themeOf("@utility tab { color: blue; }");
		expect(ruleBody(applyTo(".x { @apply tab; }", red).css, ".x")).toBe("color: red;");
		expect(ruleBody(applyTo(".x { @apply tab; }", blue).css, ".x")).toBe("color: blue;");
		expect(applyTo(".x { @apply tab; }", shippedDefaults()).warnings).toHaveLength(1);
	});
});

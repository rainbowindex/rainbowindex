/**
 * Where `@apply` may stand and what it takes (integrations/postcss/apply.ts):
 * inside a rule, a list of classes the compiler resolves, and `@slot` only
 * inside a `@custom` variant.
 */

import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/apply.js";
import { ruleBody } from "../helpers/compiled-css.js";
import { withCode } from "../helpers/diagnostics.js";
import { entry } from "../helpers/test-project.js";
import { applyRun, markupRuleBody } from "./kit.js";

// The kit's project holds one page and no classes: every class compiled and
// every warning raised comes from the CSS a test writes.
const run = (css: string) => applyRun(entry(css));

describe("an @apply", () => {
	it("at the top level is reported and dropped (RI-1006)", async () => {
		const { css, codes } = await run("@apply flex;");
		expect(codes).toEqual(["RI-1006"]);
		expect(css).not.toContain("@apply");
	});

	it("past the class-count limit is reported and dropped (RI-1006)", async () => {
		const many = Array.from({ length: 501 }, (_, i) => `p-${i}`).join(" ");
		const result = await run(`.x { @apply ${many}; }`);
		const { css } = result;
		expect(result.codes).toEqual(["RI-1006"]);
		expect(withCode(result, "RI-1006")).toEqual([expect.stringMatching(/limit: 500/)]);
		expect(css).not.toContain("@apply");
	});

	it("whose rule is detached from any container is dropped", () => {
		const rule = postcss.rule({ selector: ".orphan" });
		rule.append(postcss.atRule({ name: "apply", params: "flex" }));
		const root = postcss.root();
		root.append(rule);
		// Detach the rule so the @apply has a parent rule but no grandparent.
		rule.parent = undefined;
		applyTo(root);
		expect(rule.toString()).not.toContain("@apply");
	});

	it("is spelled @a as well", async () => {
		const { css, codes } = await run(".x { @a flex; }");
		expect(codes).toEqual([]);
		expect(ruleBody(css, ".x")).toBe(markupRuleBody("flex"));
	});
});

describe("an applied class", () => {
	it("that is the bare `group` marker contributes no declarations, and is not unknown", async () => {
		const { css, codes } = await run(".card { @apply group flex; }");
		expect(codes).toEqual([]);
		expect(ruleBody(css, ".card")).toBe(markupRuleBody("flex"));
	});

	it("that no utility resolves is reported (RI-1005)", async () => {
		expect((await run(".x { @apply totally-not-a-utility; }")).codes).toEqual(["RI-1005"]);
	});

	it("with a variant nothing defines is reported, and skipped whole (RI-1004)", async () => {
		// The compile reports it; the plugin's pass only writes what resolved
		// (surfaces.test.ts).
		const { css, codes } = await run(".x { @apply nosuchvariant:flex; }");
		expect(codes).toEqual(["RI-1004"]);
		expect(ruleBody(css, ".x")).not.toContain("display: flex");
	});
});

describe("@slot", () => {
	it.each([
		["a standalone named @slot", "@slot header { @apply flex; }"],
		["the grouped form", "@slot { header { @apply flex; } }"],
	])("is reported and dropped as %s, with no [data-slot] sugar (RI-1037)", async (_form, css) => {
		const out = await run(css);
		expect(out.codes).toEqual(["RI-1037"]);
		// The directive must not leak into output, and the old sugar is gone.
		expect(out.css).not.toContain("@slot");
		expect(out.css).not.toContain("data-slot");
	});

	it("is the placeholder of a @custom variant, which still resolves through @apply", async () => {
		const { css, codes } = await run(
			"@custom hocus { &:hover, &:focus { @slot; } } .x { @apply hocus:flex; }",
		);
		expect(codes).toEqual([]);
		expect(css).toMatch(/:hover/);
		expect(css).toMatch(/display:\s*flex/);
	});
});

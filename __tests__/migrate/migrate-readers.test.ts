/**
 * The migrator reads CSS with the compiler's own readers: a `@theme`
 * declaration as every declaration is read (css/rule-body.ts,
 * `parseDeclaration`), and a `@source` prelude as this compiler reads its own
 * `@source` (directives/source.ts, `parseSourceDirective`). Each case below is
 * one where its private reader read something else.
 */

import { describe, expect, test } from "vitest";
import { codesOf } from "../helpers/diagnostics.js";
import { expectMigrated, migrate, withoutHeader } from "./helpers.js";

/** The migrated stylesheet without the header every migration writes. */
function body(css: string): string {
	return withoutHeader(migrate(css, { entry: "src/app.css" }).css).trim();
}

describe("a @theme declaration", () => {
	test("keeps what a quoted string holds, a no-break space included", () => {
		// CSS whitespace is not `\\s`: collapsing the no-break space would name
		// another font without a word to anyone.
		expect(body('@theme {\n  --font-display: "Inter\u00a0Display",\n    sans-serif;\n}\n')).toBe(
			'@font {\n\tdisplay: "Inter\u00a0Display", sans-serif;\n}',
		);
	});

	test("reports a family name the `@font` reader will reduce", () => {
		const declaration = '--font-display: "Inter\u00a0Display", sans-serif';
		const result = migrate(`@theme {\n\t${declaration};\n}\n`);
		expect(result.manual).toEqual([
			expect.objectContaining({
				found: declaration,
				reason: expect.stringContaining('"InterDisplay"'),
			}),
		]);
		const { analysis } = expectMigrated(result.css, { clean: false });
		expect(codesOf(analysis)).toEqual(["RI-1217"]);
	});

	test("says nothing of a family name the `@font` reader reads as written", () => {
		const result = migrate(`@theme {
	--font-sans: ui-sans-serif, system-ui, "Segoe UI Emoji";
	--font-brand: var(--font-geist-sans);
}`);
		expect(result.manual).toEqual([]);
		expectMigrated(result.css);
	});

	test("collapses CSS whitespace as the compiler does", () => {
		expect(body("@theme {\n  --shadow-x: 0 0 1px red ,\n    0 0 2px blue;\n}\n")).toBe(
			"@shadow {\n\tx: 0 0 1px red, 0 0 2px blue;\n}",
		);
	});

	test.each([
		["--color-brand: red !important", "@color {\n\tbrand: red;\n}", "bg-brand"],
		["--font-weight-chunky: 850 !important", "@weight {\n\tchunky: 850;\n}", "font-chunky"],
		["--breakpoint-tablet: 48rem !important", "@breakpoint {\n\ttablet: 48rem;\n}", "tablet:flex"],
		["--font-display: Inter !important", "@font {\n\tdisplay: Inter;\n}", "font-display"],
	])("`%s` keeps its token, without the flag, and says so", (declaration, block, className) => {
		const result = migrate(`@theme {\n\t${declaration};\n}\n`);
		expect(result.css).toContain(block);
		expect(result.manual).toEqual([
			expect.objectContaining({
				found: declaration,
				reason: expect.stringContaining("`!important`"),
			}),
		]);
		expectMigrated(result.css, { resolves: [className] });
	});

	test("`!important` on a modifier leaves the entry's value whole, and says so", () => {
		const result = migrate("@theme { --text-lg: 1rem; --text-lg--line-height: 1.5 !important; }");
		expect(result.css).toContain("lg: 1rem, 1.5;");
		expect(result.manual.map((step) => step.found)).toEqual([
			"--text-lg--line-height: 1.5 !important",
		]);
		expectMigrated(result.css, { resolves: ["text-lg"] });
	});

	test("`!important` on a clear still clears, and says so", () => {
		const result = migrate("@theme { --color-red-500: initial !important; }");
		expect(result.css).toContain("red-500: initial;");
		expect(result.manual.map((step) => step.found)).toEqual([
			"--color-red-500: initial !important",
		]);
		expectMigrated(result.css, { preset: true, rejects: ["bg-red-500"] });
	});

	test("`!important` stays on a custom property carried into `:root`, which CSS reads", () => {
		const result = migrate("@theme { --brand-hue: 10 !important; }");
		expect(result.css).toContain(":root {\n\t--brand-hue: 10 !important;\n}");
		expect(result.manual).toEqual([]);
		expectMigrated(result.css);
	});
});

describe("a @source prelude", () => {
	test("that this compiler cannot read goes out as written, for the build to report", () => {
		const malformed = migrate("@source inline(underline);", { entry: "src/app.css" });
		expect(malformed.css).toContain("@source inline(underline);");
		expect(malformed.manual).toEqual([]);
		// An empty prelude names nothing — rebased, it would become a scan of the
		// stylesheet's whole folder.
		expect(body("@source;")).toBe("@source;");
	});

	test("keeps a glob's escapes, which are not path separators", () => {
		expect(body('@source "./app/\\[slug\\]/page.tsx";')).toContain(
			'@source "src/app/\\[slug\\]/page.tsx";',
		);
	});

	test("reads `not` and the pattern's quotes as this compiler does", () => {
		expect(body('@source not   "./legacy";')).toBe('@source not "src/legacy/**";');
		const notInline = migrate("@source not inline(x);", { entry: "src/app.css" });
		expect(notInline.manual.map((step) => step.found)).toEqual(["@source not inline(x)"]);
	});
});

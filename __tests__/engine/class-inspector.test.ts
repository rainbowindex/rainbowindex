/**
 * The class inspector (engine/inspector.ts): `validate` answers, for one class,
 * whether it compiles and what to suggest when it does not — exactly when the
 * compiler emits a rule for it, markers aside — and `explain` shows the rule,
 * both read off the engine's per-theme memo.
 */

import { describe, expect, test } from "vitest";
import { listVariants } from "../../src/cascade/variants.js";
import { compileClassMemo } from "../../src/engine/class-entry.js";
import { createCompiler } from "../../src/engine/index.js";
import { createClassInspector } from "../../src/engine/inspector.js";
import { withCode } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { compileClasses } from "../helpers/rules.js";
import { readTheme, themeOf } from "../helpers/theme.js";

// No breakpoint ships, so the suites that check responsive and container
// variants declare the ones they name.
const baseTheme = themeOf("@breakpoint { sm: 40rem; md: 48rem; }");

const customTheme = themeOf(`
${BRAND_COLOR}@breakpoint { tablet: 50rem; }
@utility card { background: red; padding: 1rem; }
@custom hocus { &:hover, &:focus { @slot; } }
`);

describe("the inspector", () => {
	test("is one per theme object, so every caller reads the same corpora", () => {
		const theme = themeOf("");
		expect(createClassInspector(theme)).toBe(createClassInspector(theme));
		expect(createClassInspector(themeOf(""))).not.toBe(createClassInspector(theme));
	});
});

describe("createClassInspector — validate", () => {
	const inspector = createClassInspector(baseTheme);

	test.each([
		"flex",
		"px-4",
		"hover:bg-theme-500",
		"sm:flex",
		"@md:flex",
		"w-[37rem]",
		"[color:red]",
		"flex!",
		"-translate-x-2",
		"data-[state=open]:flex",
		"group-hover:underline",
		"dark:sm:hover:bg-theme-500",
	])("accepts %s", (cls) => {
		expect(inspector.validate(cls)).toEqual({ ok: true });
	});

	test("unknown utility with typo suggestion", () => {
		expect(inspector.validate("felx")).toEqual({
			ok: false,
			reason: "unknown-utility",
			offender: "felx",
			suggestion: "flex",
		});
	});

	test("unknown utility keeps the offender base under variants and important", () => {
		const result = inspector.validate("hover:felx!");
		expect(result).toMatchObject({ ok: false, reason: "unknown-utility", offender: "felx" });
	});

	test("functional value typo suggests the enumerated neighbor", () => {
		expect(inspector.validate("bg-thme-500")).toEqual({
			ok: false,
			reason: "unknown-utility",
			offender: "bg-thme-500",
			suggestion: "bg-theme-500",
		});
	});

	test("unknown utility with no near match gets no suggestion", () => {
		const result = inspector.validate("definitely-not-a-thing");
		expect(result).toMatchObject({ ok: false, reason: "unknown-utility" });
		if (result.ok) return;
		expect(result.suggestion).toBeUndefined();
	});

	test("unknown variant with typo suggestion", () => {
		expect(inspector.validate("hver:flex")).toEqual({
			ok: false,
			reason: "unknown-variant",
			offender: "hver",
			suggestion: "hover",
		});
	});

	test("malformed arbitrary value", () => {
		expect(inspector.validate("foo-[3px]")).toMatchObject({
			ok: false,
			reason: "invalid-arbitrary",
		});
	});

	test("invalid-arbitrary is the compile loop's own RI-1002 reading", () => {
		// One predicate for both: a bracket the loop would not report — attribute
		// syntax, whitespace, identifier arithmetic — is not an arbitrary value
		// gone wrong, it is text, and the inspector says unknown-utility like it
		// would for any other name it cannot place.
		for (const cls of ["foo-[3px]", "foo-[color:red]", "bar-[url(x.png)]"]) {
			expect(compileClassMemo(cls, baseTheme), cls).toMatchObject({
				kind: "unknown-utility",
				arbitraryWarning: { code: "RI-1002" },
			});
			expect(inspector.validate(cls), cls).toMatchObject({ reason: "invalid-arbitrary" });
		}
		for (const cls of ["foo-[a=b]", "foo-[a b]", "foo-[i+1]"]) {
			expect(compileClassMemo(cls, baseTheme), cls).toMatchObject({
				kind: "unknown-utility",
				arbitraryWarning: null,
			});
			expect(inspector.validate(cls), cls).toMatchObject({ reason: "unknown-utility" });
		}
	});

	test("answers are read off the engine's per-theme memo, with no cache of its own", () => {
		const entry = compileClassMemo("hver:flex", baseTheme);
		expect(compileClassMemo("hver:flex", baseTheme)).toBe(entry);
		const first = inspector.validate("hver:flex");
		expect(inspector.validate("hver:flex")).toEqual(first);
		// And the build sees the same answer for the same class.
		const compiled = compileClasses(["hver:flex"], baseTheme);
		expect(compiled.rules).toEqual([]);
		expect(withCode(compiled, "RI-1004")).toEqual([
			expect.stringContaining('Unknown variant "hver"'),
		]);
	});
});

describe("createClassInspector — custom theme", () => {
	const inspector = createClassInspector(customTheme);

	test("theme colors drive functional utilities", () => {
		expect(inspector.validate("bg-brand-500")).toEqual({ ok: true });
		expect(inspector.validate("text-brand-300")).toEqual({ ok: true });
	});

	test("custom breakpoint works as variant and container", () => {
		expect(inspector.validate("tablet:flex")).toEqual({ ok: true });
		expect(inspector.validate("@tablet:flex")).toEqual({ ok: true });
	});

	test("custom @utility resolves", () => {
		expect(inspector.validate("card")).toEqual({ ok: true });
	});

	test("custom @custom variant resolves and its typo is suggested", () => {
		expect(inspector.validate("hocus:flex")).toEqual({ ok: true });
		expect(inspector.validate("hocsu:flex")).toEqual({
			ok: false,
			reason: "unknown-variant",
			offender: "hocsu",
			suggestion: "hocus",
		});
	});

	test("custom static utility joins the suggestion corpus", () => {
		expect(inspector.validate("carrd")).toEqual({
			ok: false,
			reason: "unknown-utility",
			offender: "carrd",
			suggestion: "card",
		});
	});

	test("theme-color value typo suggests the enumerated neighbor", () => {
		expect(inspector.validate("bg-brnd-500")).toEqual({
			ok: false,
			reason: "unknown-utility",
			offender: "bg-brnd-500",
			suggestion: "bg-brand-500",
		});
	});

	test("variant prefix survives a value-typo suggestion lookup", () => {
		expect(inspector.validate("hover:bg-brnd-500")).toMatchObject({
			ok: false,
			reason: "unknown-utility",
			offender: "bg-brnd-500",
			suggestion: "bg-brand-500",
		});
	});
});

describe("createClassInspector — explain", () => {
	const inspector = createClassInspector(baseTheme);

	test("explains a plain utility", () => {
		const explanation = inspector.explain("px-4");
		expect(explanation).not.toBeNull();
		expect(explanation?.selector).toBe(".px-4");
		expect(explanation?.css).toContain(".px-4");
		expect(explanation?.declarations.length).toBeGreaterThan(0);
		for (const decl of explanation?.declarations ?? []) {
			expect(decl.property).toContain("padding");
		}
		expect(explanation?.parsed.utility).toBe("px");
		expect(explanation?.parsed.value).toBe("4");
	});

	test("variant wrapping shows up in the rule text", () => {
		expect(inspector.explain("hover:bg-theme-500")?.css).toContain(":hover");
		expect(inspector.explain("sm:flex")?.css).toContain("@media (min-width:");
		expect(inspector.explain("dark:flex")?.css).toContain("prefers-color-scheme: dark");
	});

	test("important propagates into declarations", () => {
		expect(inspector.explain("flex!")?.css).toContain("!important");
	});

	test("invalid classes explain as null", () => {
		expect(inspector.explain("felx")).toBeNull();
		expect(inspector.explain("hver:flex")).toBeNull();
	});
});

describe("validate ⟺ compile parity", () => {
	// The inspector's contract: validate(cls).ok exactly when the compiler emits
	// a rule for cls — with one deliberate exception. A marker class (`group`,
	// `peer/item`) is valid and emits nothing, because it is worn by the markup
	// so a `group-*` variant has an anchor, exactly as upstream treats it. The
	// exception is listed here rather than left implicit: a validator that
	// silently accepts classes the compiler discards is the failure this suite
	// exists to catch.
	const markers = new Set(["group", "peer", "group/item", "peer/sidebar"]);
	const corpus = [
		"flex",
		"px-4",
		"felx",
		"hover:bg-theme-500",
		"hver:flex",
		"unknownthing",
		"w-[37rem]",
		"foo-[3px]",
		"[color:red]",
		"data-[state=open]:opacity-50",
		"card",
		"hocus:flex",
		"tablet:flex",
		"bg-brand-500",
		"-translate-x-2",
		"flex!",
		"@md:flex",
		"group-hover:underline",
		"nth-[2n+1]:flex",
		"supports-[display:grid]:grid",
		// Markers, and the spellings that must NOT be one: a marker under a
		// variant or carrying `!` cannot anchor anything, because `.sm\:group` in
		// the DOM is not `.group`.
		"group",
		"peer",
		"group/item",
		"peer/sidebar",
		"hover:group",
		"sm:group",
		"group!",
		"group/a/b",
		"grouper",
	];

	test.each([
		["default", baseTheme],
		["custom", customTheme],
	] as const)("%s theme", (_label, theme) => {
		const inspector = createClassInspector(theme);
		const compiler = createCompiler();
		for (const cls of corpus) {
			const compiled = compiler.compile([cls], theme).rules.length > 0;
			expect(inspector.validate(cls).ok, `parity for "${cls}"`).toBe(compiled || markers.has(cls));
		}
	});
});

describe("listVariants", () => {
	test("enumerates concrete variants across kinds", () => {
		const variants = listVariants(customTheme);
		const byName = new Map(variants.map((v) => [v.name, v]));

		expect(byName.get("hover")).toMatchObject({ kind: "pseudo-class", wraps: ":hover" });
		expect(byName.get("before")).toMatchObject({ kind: "pseudo-element", wraps: "::before" });
		expect(byName.get("details-content")).toMatchObject({
			kind: "pseudo-element",
			wraps: "::details-content",
		});
		expect(byName.get("dark")).toMatchObject({ kind: "media" });
		expect(byName.get("tablet")).toMatchObject({
			kind: "breakpoint",
			wraps: "@media (min-width: 50rem)",
		});
		expect(byName.get("@tablet")).toMatchObject({ kind: "container" });
		expect(byName.get("hocus")).toMatchObject({ kind: "custom" });
		expect(byName.get("rtl")).toMatchObject({ kind: "special" });
		expect(byName.get("data-")).toMatchObject({ kind: "pattern" });
	});

	test("every concrete variant validates through the inspector", () => {
		const inspector = createClassInspector(customTheme);
		for (const variant of listVariants(customTheme)) {
			if (variant.kind === "pattern") continue;
			const result = inspector.validate(`${variant.name}:flex`);
			expect(result.ok, `variant "${variant.name}" should resolve`).toBe(true);
		}
	});

	test("a custom variant as long as the directive accepts resolves and is listed", () => {
		// One limit, the documented 2,000 characters. The resolver used to hold
		// `@custom` to the arbitrary-variant cap of 500 as well, so a selector in
		// between parsed into the theme and then never resolved.
		const longSelector = `${"&:not(.x)".repeat(70)} { @slot; }`;
		const longTheme = themeOf(`@custom long { ${longSelector} }`);
		expect(listVariants(longTheme).some((v) => v.name === "long")).toBe(true);
		expect(createClassInspector(longTheme).validate("long:flex")).toEqual({ ok: true });
	});

	test("custom variants the resolver rejects are not listed", () => {
		// An at-rule that cannot wrap a rule is refused where it is declared
		// (RI-1052), so a parsed theme never holds one. A theme built by hand
		// can, and it must still not be listed or offered as a suggestion.
		const { theme: parsed, codes } = readTheme("@custom bad (@import url(x));");
		expect(codes).toEqual(["RI-1052"]);
		expect(parsed.customVariants).toHaveLength(0);
		const badTheme = {
			...parsed,
			customVariants: [{ kind: "at-rule" as const, name: "bad", atRule: "@import url(x)" }],
		};
		expect(listVariants(badTheme).some((v) => v.name === "bad")).toBe(false);

		const inspector = createClassInspector(badTheme);
		const result = inspector.validate("bad:flex");
		expect(result).toMatchObject({ ok: false, reason: "unknown-variant" });
		if (result.ok) return;
		expect(result.suggestion).not.toBe("bad");
	});

	test("inspector.variants() is cached and frozen", () => {
		const inspector = createClassInspector(baseTheme);
		const first = inspector.variants();
		expect(inspector.variants()).toBe(first);
		expect(Object.isFrozen(first)).toBe(true);
	});
});

/**
 * Markers are the one class the inspector calls valid with no rule behind it.
 * The variant half landed first (`group-hover/item:` works), which left the
 * markup a named group needs on its parent reading as unknown — so an editor
 * or lint rule flagged correct Tailwind.
 */
describe("marker classes", () => {
	const inspector = createClassInspector(baseTheme);

	test.each(["group", "peer", "group/item", "peer/sidebar"])("%s is valid", (cls) => {
		expect(inspector.validate(cls)).toEqual({ ok: true });
	});

	test("explains as a marker: no declarations, no CSS, an anchor selector", () => {
		const e = inspector.explain("group/item");
		expect(e?.marker).toBe(true);
		expect(e?.declarations).toEqual([]);
		expect(e?.css).toBe("");
		// What a `group-*/item:` variant will look for on this element.
		expect(e?.selector).toBe(".group\\/item");
	});

	test.each(["hover:group", "sm:group", "group!", "-group", "group/", "group/a/b", "grouper"])(
		"%s is not a marker",
		(cls) => {
			expect(inspector.validate(cls).ok).toBe(false);
		},
	);

	test("a project's own @utility wins over the marker", () => {
		// The marker is answered after the resolvers, not before, so defining
		// `group` yourself still gets you a real rule.
		const theme = themeOf("@utility group { display: contents; }");
		const e = createClassInspector(theme).explain("group");
		expect(e?.marker).toBeUndefined();
		expect(e?.declarations).toEqual([{ property: "display", value: "contents" }]);
	});
});

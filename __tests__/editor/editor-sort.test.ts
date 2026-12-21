/**
 * The class sort — one ordering, shared by every consumer.
 *
 * The contract worth pinning is not "produces some order" but "produces the
 * emission order": a sorted class list has to read the same way the generated
 * stylesheet does, or an editor command and the CSS it is describing disagree.
 * So the central test compiles the same classes and compares the two orders
 * directly, rather than asserting a hand-written expectation that would drift
 * the moment a property group moves.
 */

import { describe, expect, test } from "vitest";
import { createEditorSession } from "../../src/editor/session.js";
import { compareClassesUnder } from "../../src/editor/sort.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { createClassInspector } from "../../src/engine/inspector.js";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { expectInOrder } from "../helpers/kit/order.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";

const THEME_CSS = `${BRAND_COLOR}@breakpoint { sm: 40rem; lg: 64rem; }`;
const theme = themeOf(THEME_CSS);

/** A class list sorted against a theme — what a session runs. */
const sortClasses = (theme: ResolvedTheme, classes: readonly string[]): string[] =>
	[...classes].sort(compareClassesUnder(theme));

/** The order the compiler emits rules in, as the class names the rules are for. */
function emissionOrder(classes: string[]): string[] {
	// A rule's selector holds its class escaped, ended by whatever a variant
	// adds — `.hover\:px-4:hover` — and never by more of a name: `.pt-4` is not
	// the class of `.pt-40`.
	const { rules } = compileClasses(classes, theme);
	return rules.flatMap((rule) => {
		const cls = classes.find((name) => hasRuleFor(rule.selector, name));
		return cls === undefined ? [] : [cls];
	});
}

describe("sorting by compareClassesUnder", () => {
	test("matches the order the compiler emits the rules in", () => {
		const classes = [
			"text-brand-500",
			"lg:flex",
			"p-4",
			"hover:bg-brand-600",
			"flex",
			"pt-8",
			"sm:block",
			"z-10",
		];
		expect(sortClasses(theme, classes)).toEqual(emissionOrder(classes));
	});

	test("puts shorthands before their longhands", () => {
		expect(sortClasses(theme, ["pt-8", "p-4"])).toEqual(["p-4", "pt-8"]);
		expect(sortClasses(theme, ["mt-2", "m-1"])).toEqual(["m-1", "mt-2"]);
	});

	test("puts unresolvable classes first, in the order they were written", () => {
		const sorted = sortClasses(theme, ["p-4", "my-component", "flex", "felx", "card-body"]);
		expect(sorted.slice(0, 3)).toEqual(["my-component", "felx", "card-body"]);
		expect(sorted.slice(3)).toEqual(["flex", "p-4"]);
	});

	test("ties break on the escaped selector, not on the class name", () => {
		// `pt-4!` and `pt-40` are both padding-block-start with no variant, so
		// they share a cascade key and only the tie-break separates them. The two
		// candidates disagree: by class name `!` (0x21) sorts before `0`, by
		// selector the escaping backslash (0x5C) sorts after it. The emitted
		// CSS uses the selector, so this is the one that has to win.
		expect(sortClasses(theme, ["pt-4!", "pt-40"])).toEqual(["pt-40", "pt-4!"]);
		expect(sortClasses(theme, ["pt-4!", "pt-40"])).toEqual(emissionOrder(["pt-4!", "pt-40"]));
	});

	test("keeps duplicates — a formatter must not delete a class", () => {
		expect(sortClasses(theme, ["p-4", "flex", "p-4"])).toEqual(["flex", "p-4", "p-4"]);
		expect(sortClasses(theme, ["nope", "nope"])).toEqual(["nope", "nope"]);
	});

	test("orders variants after the base utilities they modify", () => {
		const sorted = sortClasses(theme, ["hover:bg-brand-600", "bg-brand-500", "sm:bg-brand-700"]);
		expect(sorted[0]).toBe("bg-brand-500");
		expect(sorted).toContain("sm:bg-brand-700");
		expect(sorted).toContain("hover:bg-brand-600");
	});

	test("is idempotent and does not mutate its input", () => {
		const input = ["pt-8", "flex", "p-4", "custom"];
		const frozen = Object.freeze([...input]);
		const once = sortClasses(theme, frozen);
		expect(sortClasses(theme, once)).toEqual(once);
		expect([...frozen]).toEqual(input);
		expect(once).not.toBe(frozen);
	});

	test("is total: the result is a permutation of the input", () => {
		const input = ["z-10", "grid", "gap-2", "unknown-thing", "sm:hidden", "group", "p-4"];
		const sorted = sortClasses(theme, input);
		expect([...sorted].sort()).toEqual([...input].sort());
	});

	test("a marker class sorts with the classes that carry no cascade position", () => {
		// `group` is valid and emits nothing, so it cannot compete for a slot.
		const sorted = sortClasses(theme, ["p-4", "group", "flex"]);
		expectInOrder(["group", "flex"].map((cls) => [cls, sorted.indexOf(cls)] as const));
	});

	test("theme-defined breakpoints order by their own widths", () => {
		const wide = themeOf(`@breakpoint { tiny: 20rem; huge: 90rem; }`);
		expect(sortClasses(wide, ["huge:flex", "tiny:flex", "flex"])).toEqual([
			"flex",
			"tiny:flex",
			"huge:flex",
		]);
	});

	test("the same input gives the same output regardless of input order", () => {
		const a = ["p-4", "flex", "hover:underline", "z-10"];
		const b = ["z-10", "hover:underline", "flex", "p-4"];
		expect(sortClasses(theme, a)).toEqual(sortClasses(theme, b));
	});

	test("answers with a sign: unknown classes tie, and go before every class with a rule", () => {
		const compare = compareClassesUnder(theme);
		expect(compare("felx", "nope")).toBe(0);
		expect(compare("felx", "p-4")).toBeLessThan(0);
		expect(compare("p-4", "pt-8")).toBeLessThan(0);
		expect(compare("pt-8", "p-4")).toBeGreaterThan(0);
	});

	test("orders by every variant of a stack and by a width however long", () => {
		const compare = compareClassesUnder(theme);
		expect(compare("sm:dark:hover:first:p-2", "sm:dark:hover:last:p-2")).toBeLessThan(0);
		expect(compare("min-[5000px]:p-2", "min-[6000px]:p-2")).toBeLessThan(0);
		expect(compare("min-[6000px]:p-2", "min-[5000px]:p-2")).toBeGreaterThan(0);
	});
});

describe("EditorSession.sortClasses", () => {
	test("orders by a fourth variant, and by a width past 4,094px", () => {
		// Each pair is the reverse of its class names' order, so a tie left to the
		// selector would put it the other way round.
		const session = createEditorSession({ css: THEME_CSS });
		expect(session.sortClasses(["sm:dark:hover:even:p-2", "sm:dark:hover:first:p-2"])).toEqual([
			"sm:dark:hover:first:p-2",
			"sm:dark:hover:even:p-2",
		]);
		expect(session.sortClasses(["min-[10000px]:p-2", "min-[9000px]:p-2"])).toEqual([
			"min-[9000px]:p-2",
			"min-[10000px]:p-2",
		]);
	});

	test("sorts through the session's theme", () => {
		const session = createEditorSession({ css: THEME_CSS });
		expect(session.sortClasses(["pt-8", "p-4", "text-brand-500"])).toEqual(
			sortClasses(theme, ["pt-8", "p-4", "text-brand-500"]),
		);
	});

	test("follows setCss", () => {
		const session = createEditorSession({ css: BRAND_COLOR });
		// `zzz` resolves to nothing under either theme, so it stays in front.
		expect(session.sortClasses(["bg-brand-500", "zzz"])).toEqual(["zzz", "bg-brand-500"]);

		// brand is gone; bg-brand-500 becomes unresolvable and joins it there.
		session.setCss(`@color { ocean: 0.12 220; }`);
		expect(session.sortClasses(["flex", "bg-brand-500"])).toEqual(["bg-brand-500", "flex"]);
	});
});

describe("the order as the session publishes it", () => {
	const classes = [
		"text-brand-500",
		"lg:flex",
		"p-4",
		"hover:bg-brand-600",
		"felx",
		"group",
		"pt-8",
		"sm:block",
		"sm:dark:hover:first:p-2",
		"sm:dark:hover:last:p-2",
		"min-[5000px]:p-2",
		"min-[6000px]:p-2",
		"z-10",
	];

	test("is the session's, bound so `Array#sort` can take it as it is", () => {
		const session = createEditorSession({ css: THEME_CSS });
		const { compareClasses } = session;
		expect([...classes].sort(compareClasses)).toEqual(session.sortClasses(classes));
		session.setCss("@color { ocean: 0.12 220; }");
		expect(compareClasses("bg-brand-500", "flex")).toBeLessThan(0);
	});

	test("is the one published form of the order: no explanation or rule carries a key", () => {
		const explanation = createClassInspector(theme).explain("hover:p-4");
		expect(explanation).not.toBeNull();
		expect(Object.keys(explanation ?? {})).not.toContain("sortKey");
		expect(Object.keys(explanation ?? {})).not.toContain("tieKey");
		const [rule] = compileClasses(["hover:p-4"], theme).rules;
		expect(Object.keys(rule).sort()).toEqual(["css", "selector"]);
	});
});

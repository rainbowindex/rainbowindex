import { describe, expect, it } from "vitest";
import {
	atRules,
	compiledAs,
	declarationsOf,
	declared,
	expectNoRules,
	expectRules,
	keyframesIn,
	lastResetHeadings,
	nestedAtRule,
	nestedRules,
	ownDeclarations,
	placedDeclarations,
	preflightsIn,
	readCSS,
	readRules,
	rootBlocksIn,
	rootVariables,
	ruleBody,
	ruleIn,
	ruleShapes,
	rulesFor,
	rulesOn,
	tokenLayer,
	tokenLayersIn,
	underReducedMotion,
} from "./compiled-css.js";

/** An entry's output, in miniature: preflight, the theme's `:root`, a heading reset and two rules. */
const ENTRY = `*, ::before, ::after { box-sizing: border-box; margin: 0; }
h1, h2, h3, h4, h5, h6 { font-size: inherit; }
:root { --color-brand: red; --spacing: 0.25rem; }
@media (prefers-color-scheme: dark) { :root { --color-brand: pink; } }
.card {
	padding: 1rem;
	padding: 2rem;
	&:hover { color: red; }
	&:hover { color: blue; }
	@media (forced-colors: active) { outline: 1px solid; }
}
@media (min-width: 40rem) {
	.card { padding: 3rem; }
}
.flat   {  color :  red ;  }
`;

/** A referencing stylesheet's output: the tokens its rules read, at zero specificity. */
const REFERENCING = `:where(:root) { --color-brand: red; }
.btn { color: var(--color-brand); --color-brand: blue; }
`;

describe("the kind a compile wrote", () => {
	it("is an entry with one preflight and a bare :root, and referencing with neither", () => {
		expect(preflightsIn(ENTRY)).toBe(1);
		expect(rootBlocksIn(ENTRY)).toBe(2);
		expect(compiledAs(ENTRY)).toBe("entry");
		expect(compiledAs(REFERENCING)).toBe("referencing");
		expect(rootBlocksIn(REFERENCING)).toBe(0);
	});

	it("throws for output with one marker and not the other, or a second preflight", () => {
		expect(() => compiledAs(":root { --x: 1; }")).toThrow(/no preflight/);
		expect(() => compiledAs(`${ENTRY}\n${ENTRY}`)).toThrow(/2 preflights/);
	});

	it("finds where the last heading reset starts", () => {
		expect(lastResetHeadings(ENTRY)).toBe(ENTRY.indexOf("h1, h2"));
		expect(lastResetHeadings(REFERENCING)).toBe(-1);
	});

	it("reads text or a parsed root alike", () => {
		const root = readCSS(ENTRY);
		expect(compiledAs(root)).toBe("entry");
		expect(rootVariables(root)).toEqual(rootVariables(ENTRY));
	});
});

describe("tokens", () => {
	it("lists every value declared for a token, in order, the token layer's apart", () => {
		expect(declared(REFERENCING, "color-brand")).toEqual(["red", "blue"]);
		expect(declared(REFERENCING, "color-brand", { tokenLayer: false })).toEqual(["blue"]);
	});

	it("reads the token layer as the printer writes it, and counts the layers", () => {
		expect(tokenLayer(REFERENCING)).toEqual(["--color-brand: red;"]);
		expect(tokenLayer(ENTRY)).toEqual([]);
		expect(tokenLayersIn(REFERENCING)).toBe(1);
		expect(tokenLayersIn(`${REFERENCING}\n${REFERENCING}`)).toBe(2);
		expect(tokenLayersIn(ENTRY)).toBe(0);
	});

	it("reads what :root declares, the last value winning, wherever the block is", () => {
		expect(rootVariables(ENTRY)).toEqual({ "--color-brand": "pink", "--spacing": "0.25rem" });
	});
});

describe("rules", () => {
	it("reads every rule once, at any depth, with its wrappers and its own declarations", () => {
		const card = readRules(ENTRY).filter(({ selector }) => selector === ".card");
		expect(card.map(({ wrappers, own }) => [wrappers, own])).toEqual([
			[[], { padding: "2rem" }],
			[["@media (min-width: 40rem)"], { padding: "3rem" }],
		]);
		expect(card.map(({ flat }) => flat)).toEqual([false, true]);
	});

	it("finds the rules on one selector however spaced, and the rules for one class", () => {
		expect(rulesOn(ENTRY, ".card").map(({ wrappers }) => wrappers)).toEqual([
			[],
			["@media (min-width: 40rem)"],
		]);
		expect(rulesOn(ENTRY, "  .flat ")).toHaveLength(1);
		expect(rulesOn(ENTRY, ".car")).toEqual([]);
		const css = ".p-4 { x: 1 } .hover\\:p-4:hover { x: 2 } .p-40 { x: 3 }";
		expect(rulesFor(css, "p-4").map(({ selector }) => selector)).toEqual([".p-4"]);
		expect(rulesFor(css, "hover:p-4").map(({ selector }) => selector)).toEqual([
			".hover\\:p-4:hover",
		]);
	});

	it("expects a rule for each class, or for none, naming every one that fails", () => {
		const css = ".p-4 { x: 1 } .flex { x: 2 }";
		expectRules(css, ["p-4", "flex"]);
		expectNoRules(css, ["p-40", "grid"]);
		expect(() => expectRules(css, ["p-4", "grid", "p-40"])).toThrow(/grid[\s\S]*p-40/);
		expect(() => expectNoRules(css, ["grid", "flex", "p-4"])).toThrow(/flex[\s\S]*p-4/);
	});

	it("reads a selector's declarations outside any at-rule, the later winning", () => {
		expect(declarationsOf(ENTRY, ".card")).toEqual({ padding: "2rem" });
		expect(declarationsOf(readCSS(ENTRY), ".card")).toEqual({ padding: "2rem" });
	});

	it("reads the first flat rule's body, and a top-level rule's text, by its selector however spaced", () => {
		expect(ruleBody(ENTRY, ".flat")).toBe("color: red;");
		expect(ruleBody(ENTRY, ".card")).toBe("padding: 3rem;");
		expect(ruleBody(ENTRY, ".none")).toBe("");
		// A comment is no block: a rule that holds one is still flat.
		expect(ruleBody(".quiet { /* ri-disable RI-1106 */ color: red; }", ".quiet")).toBe(
			"color: red;",
		);
		expect(ruleIn(ENTRY, ".flat")).toBe(".flat   {  color :  red ;  }");
		expect(ruleIn(ENTRY, ".none")).toBeNull();
	});

	it("reads each rule's shape, and nothing besides", () => {
		expect(ruleShapes(".a { color: red; }\n@media (x) { .b { margin: 0 } }")).toEqual([
			{ wrappers: [], selector: ".a", declarations: ["color: red;"] },
			{ wrappers: ["@media (x)"], selector: ".b", declarations: ["margin: 0;"] },
		]);
	});

	it("says what a reduced-motion rule applies under", () => {
		const [attribute, media, any] = readRules(
			`[data-reduced-motion="true"] .a { x: 1 }
@media (prefers-reduced-motion: reduce) { .b { x: 1 } }
.c { x: 1 }`,
		).map(({ node }) => underReducedMotion(node));
		expect([attribute, media, any]).toEqual(["attribute", "media", null]);
	});
});

describe("nested rules", () => {
	const card = readRules(ENTRY).find(({ selector, top }) => top && selector === ".card")!.node;

	it("are the rules nested directly in a rule, in order, a repeated selector each time", () => {
		expect([...nestedRules(card).keys()]).toEqual(["&:hover", "&:hover"]);
		expect([...nestedRules(card)].map(([, rule]) => ownDeclarations(rule))).toEqual([
			{ color: "red" },
			{ color: "blue" },
		]);
	});

	it("name one rule by its selector, and refuse a selector that names none or two", () => {
		const single = nestedRules(readRules(".a { &:focus { x: 1 } }")[0].node);
		expect(ownDeclarations(single.rule("&:focus"))).toEqual({ x: "1" });
		expect(() => single.rule("&:hover")).toThrow(/No nested &:hover; the rule holds &:focus/);
		expect(() => nestedRules(card).rule("&:hover")).toThrow(/2 nested &:hover/);
	});

	it("find a nested at-rule by its prelude", () => {
		expect(ownDeclarations(nestedAtRule(card, "(forced-colors: active)"))).toEqual({
			outline: "1px solid",
		});
		expect(() => nestedAtRule(card, "(hover: hover)")).toThrow(/No nested at-rule/);
	});
});

describe("at-rules", () => {
	const css = `@keyframes spin { to { rotate: 1turn; } }
@media (x) { @keyframes ping { to { scale: 2; } } }
@layer a;`;

	it("reads every at-rule of a name, at any depth, in order", () => {
		expect(atRules(css, "keyframes").map(({ params }) => params)).toEqual(["spin", "ping"]);
		expect(atRules(css, "layer")).toHaveLength(1);
		expect(atRules(css, "supports")).toEqual([]);
	});

	it("names the keyframes blocks, one per block", () => {
		expect(keyframesIn(css)).toEqual(["spin", "ping"]);
		expect(keyframesIn(`${css}\n${css}`)).toEqual(["spin", "ping", "spin", "ping"]);
	});
});

describe("placed declarations", () => {
	it("resolves nesting into each declaration's wrappers and full selector, in order", () => {
		expect(
			placedDeclarations(ENTRY).filter(({ selector }) => selector.startsWith(".card")),
		).toEqual([
			{ wrappers: [], selector: ".card", declaration: "padding: 1rem" },
			{ wrappers: [], selector: ".card", declaration: "padding: 2rem" },
			{ wrappers: [], selector: ".card:hover", declaration: "color: red" },
			{ wrappers: [], selector: ".card:hover", declaration: "color: blue" },
			{
				wrappers: ["@media (forced-colors: active)"],
				selector: ".card",
				declaration: "outline: 1px solid",
			},
			{ wrappers: ["@media (min-width: 40rem)"], selector: ".card", declaration: "padding: 3rem" },
		]);
	});

	it("reads a nested rule with no & as a descendant, and writes the subject as &", () => {
		expect(placedDeclarations(".a { .b { x: 1 } }")).toEqual([
			{ wrappers: [], selector: ".a .b", declaration: "x: 1" },
		]);
		expect(placedDeclarations(".dark .a { &:hover { x: 1 !important } }", ".a")).toEqual([
			{ wrappers: [], selector: ".dark &:hover", declaration: "x: 1 !important" },
		]);
	});
});

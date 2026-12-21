/**
 * The package ships three defaults — the colour palette, the spacing base and
 * the elevation shadows (`DEFAULT_SHADOWS`). Every other named scale starts
 * empty, and so does every other shadow name. This is the end-to-end guard for
 * that: the same classes are compiled twice, once against a bare theme and once
 * against a theme whose directives name the tokens, so a default that creeps
 * back in fails here rather than in a consumer's stylesheet.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_SHADOWS } from "../../src/theme/elevation.js";
import { compileClasses } from "../helpers/engine/rules.js";

const TOKEN_CLASSES = [
	"sm:flex",
	"shadow",
	"shadow-md",
	"@sm:flex",
	"font-bold",
	"ease-in",
	"blur-md",
	"animate-spin",
	"p-fluid-4",
	"text-fluid-lg",
	"fluid-compact",
];

/** Classes that need no token: CSS keywords and arbitrary values. */
const KEYWORD_CLASSES = [
	"blur-none",
	"ease-linear",
	"ease-[cubic-bezier(0.4,0,1,1)]",
	"animate-none",
	"animate-in",
	"fade-in-50",
	"blur-in-8",
	"font-[850]",
	"blur-[3px]",
];

const DECLARED = `
@breakpoint { sm: 40rem; }
@shadow { --DEFAULT: 0 1px 2px black; md: 0 4px 8px black; }
@weight { bold: 700; }
@ease { in: cubic-bezier(0.4, 0, 1, 1); }
@blur { md: 12px; }
@text { md: 1rem, 1.5; lg: 1.25rem, 1.4; }
@animate { spin { animation: spin 1s linear infinite; @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } } }
@fluid { min: 20rem; max: 80rem; }
@fluid compact { min: 20rem; max: 48rem; }
`;

describe("no scale ships but the elevation shadows", () => {
	it("a named-token class resolves to nothing on a bare theme", () => {
		expect(compileClasses(TOKEN_CLASSES).rules).toEqual([]);
	});

	it("every one of them comes back once a directive names the token", () => {
		const { rules } = compileClasses(TOKEN_CLASSES, DECLARED);
		expect(rules).toHaveLength(TOKEN_CLASSES.length);
	});

	it("the elevation shadows need no directive, the one scale that ships", () => {
		const elevation = Object.keys(DEFAULT_SHADOWS).map((step) => `shadow-${step}`);
		expect(elevation.length).toBeGreaterThan(0);
		expect(compileClasses(elevation).rules).toHaveLength(elevation.length);
	});

	it("keyword and arbitrary forms need no theme", () => {
		const { rules } = compileClasses(KEYWORD_CLASSES);
		expect(rules).toHaveLength(KEYWORD_CLASSES.length);
	});
});

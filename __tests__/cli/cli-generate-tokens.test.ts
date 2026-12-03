/**
 * `rainbowindex generate-tokens` (src/cli/generate-tokens.ts): a module of
 * `var()` references for code to read the theme through, and a W3C Design
 * Tokens file beside it for a tool that has no cascade. That the built CLI
 * writes both is artifacts/cli-commands.test.ts's; the header's paths on a `\`
 * platform are cli-windows-paths.test.ts's; that either one, wherever `-o`
 * points, keeps a person's file as `.bak` is cli-contracts.test.ts's.
 *
 * Which variables the module names is held to the rows `:root` is written from
 * (theme/variables.ts), the one list of them, rather than to a list of families
 * kept here.
 */

import { describe, expect, it } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { THEME_VARIABLES, type ThemeVariable } from "../../src/theme/variables.js";
import { parsed } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";
import { ACTIVATE, entry, files, read, testProject } from "../helpers/test-project.js";
import { themeOf } from "../helpers/theme.js";

const THEME = entry(`@color { brand: 0.18 330; surface: oklch(0.98 0.01 260); }
@text { body: 1rem, 1.5; display: 3rem, 1.1; }
@breakpoint { sm: 40rem; }
@shadow { card: 0 4px 8px rgb(0 0 0 / 0.15); }
@rounded { roof: 24px; }
`);

/** A theme with a token of every family a directive declares. */
const EVERY_FAMILY = entry(`@color { brand: 0.18 330; surface: #fff / #111; }
@text { body: 1rem, 1.5; }
@font { sans: system-ui; }
@breakpoint { sm: 40rem; }
@shadow { card: 0 4px 8px rgb(0 0 0 / 0.15); }
@rounded { roof: 24px; }
@weight { bold: 700; }
@ease { standard: ease-out; }
@blur { soft: 4px; }
@z { modal: 100; }
@leading { snug: 1.375; }
@tracking { tight: -0.025em; }
@opacity { dim: 0.5; }
@duration { fast: 120ms; }
@animate { spin { animation: spin 1s linear infinite; @keyframes spin { to { rotate: 360deg; } } } }
@fluid { min: 20rem; max: 80rem; }
`);

const out = captureTerminal();

/** Run `rainbowindex generate-tokens <argv>` in `root`, as the command line runs it, printing into `out`. */
const generate = (root: string, ...argv: string[]) =>
	parsed(["generate-tokens", ...argv]).runWith(cliContext(root, { stdio: out }));

/**
 * Run the command on a project whose entry is `css`, and answer the project and
 * what it wrote: the module, and `tokens.json` both as written and parsed.
 */
async function tokensOf(css: string, root = testProject({ "app.css": css })) {
	await generate(root, "--css", "app.css");
	const jsonText = read(root, "tokens.json");
	return {
		root,
		module: read(root, "rainbowindex-tokens.ts"),
		jsonText,
		json: JSON.parse(jsonText),
	};
}

/** Every variable the module hands out a reference to. */
const referenced = (module: string): string[] =>
	[...new Set([...module.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]))].sort();

/** Every variable `:root` writes for the theme `css` (theme/variables.ts). */
const writtenFor = (css: string): string[] => {
	const theme = themeOf(css);
	return [
		...new Set(
			THEME_VARIABLES.flatMap((row): readonly ThemeVariable[] => row.variables(theme)).map(
				(variable) => variable.name,
			),
		),
	].sort();
};

describe("the token module", () => {
	it("hands out var() references, not literals", async () => {
		// A `var()` keeps following the cascade, so a `[data-theme]` override or
		// a dark-mode flip still changes what the token resolves to. A baked
		// literal would freeze whichever mode happened to be active at build.
		const { module } = await tokensOf(THEME);
		expect(module).toContain('"500": "var(--color-brand-500)"');
		expect(module).toContain('surface: "var(--color-surface)"');
		expect(module).toContain('display: "var(--text-display)"');
		expect(module).toContain('card: "var(--shadow-card)"');
		expect(module).toContain('roof: "var(--rounded-roof)"');
		expect(module).toContain("as const");
	});

	it("hands out a reference to every variable `:root` writes, and to nothing else", async () => {
		// The module promises a variable for every token it lists. A reference to
		// one the compiler never writes would compile, typecheck, and paint
		// nothing; a variable it writes and the module leaves out is a token code
		// cannot reach. The rows `:root` is written from are the one list of both,
		// read over a theme with a token of every family.
		const { module } = await tokensOf(EVERY_FAMILY);
		expect(referenced(module)).toEqual(writtenFor(EVERY_FAMILY));
	});

	it("carries every canonical stop of a generative palette, and none of an explicit colour", async () => {
		// Not pruned by usage: what reads this file is code the scanner never
		// sees, so a stop no class mentions still has to be reachable.
		const { module } = await tokensOf(THEME);
		expect(module).toContain('"50": "var(--color-brand-50)"');
		expect(module).toContain('"950": "var(--color-brand-950)"');
		expect(module).not.toContain("var(--color-surface-500)");
	});

	it("orders stops numerically, as JavaScript orders the JSON", async () => {
		const { module } = await tokensOf(THEME);
		const stops = [...module.matchAll(/"(\d+)": "var\(--color-brand-\d+\)"/g)].map((m) =>
			Number(m[1]),
		);
		expect(stops.length).toBeGreaterThan(5);
		expect(stops).toEqual([...stops].sort((a, b) => a - b));
	});

	it("leaves out the namespaces the theme never declared", async () => {
		// The generated type should say what this theme has, not what the engine
		// could support — an empty `{}` group is noise in every completion list.
		const { module } = await tokensOf(THEME);
		expect(module).not.toContain("blur:");
		expect(module).not.toContain("tracking:");
	});
});

describe("tokens.json", () => {
	it("is W3C Design Tokens with resolved values", async () => {
		// A design tool has no cascade, so `var()` would be meaningless there.
		const { json } = await tokensOf(THEME);
		expect(json.color.brand["500"]).toEqual({ $type: "color", $value: expect.any(String) });
		expect(json.color.brand["500"].$value).toMatch(/^#[0-9a-f]{6}$/);
		expect(json.breakpoint.sm).toEqual({ $type: "dimension", $value: "40rem" });
		expect(json.text.display).toEqual({ $type: "dimension", $value: "3rem" });
		expect(json.shadow.card.$type).toBe("shadow");
	});

	it("writes a colour with no hex form as the CSS it is written as", async () => {
		const { json } = await tokensOf(
			`${ACTIVATE}@color { brand: #ff0000; mix: color-mix(in oklab, red, blue); }\n`,
		);
		const { color } = json;
		expect(color.brand).toEqual({ $type: "color", $value: "#ff0000" });
		expect(color.mix).toEqual({ $type: "color", $value: "color-mix(in oklab, red, blue)" });
	});
});

describe("a colour that is both a variable and a ramp", () => {
	// `paper` is a semantic colour, written as `--color-paper`, and a ramp named
	// `paper` writes its stops beside it: `:root` holds both, so both are tokens.
	it("files its one variable under DEFAULT, beside its stops, in both files", async () => {
		const { module, json } = await tokensOf(`${ACTIVATE}@color { paper: 0.18 330; }\n`);
		expect(module).toContain('DEFAULT: "var(--color-paper)"');
		expect(module).toContain('"500": "var(--color-paper-500)"');
		const { paper } = json.color;
		expect(paper.DEFAULT.$type).toBe("color");
		expect(paper["500"].$value).toMatch(/^#[0-9a-f]{6}$/);
	});

	it("keeps a semantic colour with no ramp the one reference it was", async () => {
		const { module } = await tokensOf(THEME);
		expect(module).toContain('paper: "var(--color-paper)"');
	});
});

describe("-o", () => {
	it("stops on the name tokens.json goes by, rather than lose one file to the other", async () => {
		const root = testProject({ "app.css": THEME });
		await expect(generate(root, "--css", "app.css", "-o", "tokens.json")).rejects.toThrow(
			throwsDiagnostic("RI-1621", "tokens.json"),
		);
		expect(Object.keys(files(root))).toEqual(["app.css"]);
	});
});

describe("both files", () => {
	it("are rewritten byte for byte on an unchanged theme", async () => {
		const first = await tokensOf(THEME);
		const again = await tokensOf(THEME, first.root);
		expect([again.module, again.jsonText]).toEqual([first.module, first.jsonText]);
	});

	it("do not carry the order the theme declares its tokens in", async () => {
		// Determinism is the point of sorting: two themes that declare the same
		// tokens in different orders have to produce byte-identical files, or a
		// committed token file churns every time someone reorders their CSS.
		const forward = await tokensOf(
			`${ACTIVATE}@color { alpha: 0.18 30; beta: 0.18 90; gamma: 0.18 150; }\n@breakpoint { sm: 40rem; md: 48rem; lg: 64rem; }\n`,
		);
		const reversed = await tokensOf(
			`${ACTIVATE}@color { gamma: 0.18 150; beta: 0.18 90; alpha: 0.18 30; }\n@breakpoint { lg: 64rem; md: 48rem; sm: 40rem; }\n`,
		);
		expect(reversed.module).toBe(forward.module);
		expect(reversed.jsonText).toBe(forward.jsonText);
		// And the order really is sorted, not merely equal.
		const { module } = forward;
		expect(module.indexOf("alpha:")).toBeLessThan(module.indexOf("beta:"));
		expect(module.indexOf("beta:")).toBeLessThan(module.indexOf("gamma:"));
		expect(module.indexOf("lg:")).toBeLessThan(module.indexOf("md:"));
	});
});

describe("the token files' namespace", () => {
	/** A theme of aliases, keywords and settings: what a name read back out of a variable would get wrong. */
	const SHAPES = entry(`@color { brand: 0.18 330; accent: brand; clear: transparent; }
@text { body: 1rem, 1.5; }
@fluid { min: 20rem; max: 80rem; }
@rounded { roof: 24px; }
`);

	it("is the variables the theme's rows list, every one and nothing else", async () => {
		const { module } = await tokensOf(SHAPES);
		expect(referenced(module)).toEqual(writtenFor(SHAPES));
	});

	it("gives a colour the shape `:root` writes it in, and a keyword none", async () => {
		const { module, json } = await tokensOf(SHAPES);
		// An alias onto a ramp is the ramp's stops, as `:root` writes it.
		expect(module).toContain('"500": "var(--color-accent-500)"');
		expect(module).not.toContain("var(--color-accent)");
		// A keyword is inlined where it is used, so there is no variable to hand out.
		expect(module).not.toContain("--color-clear");
		expect(json.color.clear).toBeUndefined();
	});

	it("lists a text size's line height beside it, and the settings `:root` writes", async () => {
		const { module, json } = await tokensOf(SHAPES);
		expect(module).toContain('"body-leading": "var(--text-body-leading)"');
		expect(json.text["body-leading"]).toEqual({ $type: "number", $value: "1.5" });
		expect(module).toContain('spacing: "var(--spacing)"');
		expect(json.fluid.min).toEqual({ $type: "dimension", $value: "20rem" });
	});
});

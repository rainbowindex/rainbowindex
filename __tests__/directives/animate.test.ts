/**
 * `@animate` (directives/animate.ts): an entry is a nested rule holding an
 * `animation:` shorthand and the `@keyframes` it runs, and the keyframes are
 * what tell an animation from a utility block of the same shape.
 */

import { describe, expect, it } from "vitest";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { parsed } from "../helpers/kit/css-parse.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { parseAnimateBody } from "../helpers/engine/directive-bodies.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { readTheme } from "../helpers/engine/theme.js";
import { ownEntries } from "./kit.js";

/** One canonical `@animate` entry named `spin`. */
const SPIN = `@animate {
	spin {
		animation: spin 1s linear infinite;
		@keyframes spin {
			to { transform: rotate(360deg); }
		}
	}
}`;

/** One entry named `name` with `animation: <value>` and a keyframes rule called `keyframes`. */
const animation = (name: string, value: string, keyframes = name) =>
	`@animate {\n\t${name} {\n\t\tanimation: ${value};\n\t\t@keyframes ${keyframes} { to { opacity: 1; } }\n\t}\n}`;

describe("an @animate entry", () => {
	it("reads its shorthand and its keyframes", () => {
		const { animations, codes } = parseAnimateBody(
			"spin {\n\tanimation: spin 1s linear infinite;\n\t@keyframes spin {\n\t\tfrom { transform: rotate(0deg); }\n\t\tto { transform: rotate(360deg); }\n\t}\n}\npulse {\n\tanimation: pulse 2s ease infinite;\n\t@keyframes pulse {\n\t\t0%, 100% { opacity: 1; }\n\t\t50% { opacity: 0.5; }\n\t}\n}",
		);
		expect(codes).toEqual([]);
		expect(Object.keys(animations)).toEqual(["spin", "pulse"]);
		expect(animations.spin.shorthand).toBe("spin 1s linear infinite");
		expect(animations.spin.keyframes).toContain("rotate(0deg)");
		expect(animations.spin.keyframes).toContain("rotate(360deg)");
	});

	it("emits its keyframes without the source's indentation", async () => {
		// The canonical form nests one level deeper than the one it replaced.
		// Without normalisation two spellings of one animation would emit
		// different bytes, which is the difference between a migration and a
		// diff nobody can review.
		const { css, codes } = await compileStylesheet(SPIN, ["animate-spin"]);
		expect(codes).toEqual([]);
		expect(css).toContain("--animate-spin: spin 1s linear infinite");
		expect(css).toContain("@keyframes spin {\n  to { transform: rotate(360deg); }\n}");
	});

	it("is told from a utility block by its keyframes", () => {
		// The collision this form had to be designed around: `name { … }` inside
		// a named scale is already a custom utility. An `animation:` with no
		// keyframes reads as a perfectly good utility, validates clean, and
		// animates nothing — which is exactly why that near miss warns.
		const read = readTheme(
			"@animate {\n\tspin { animation: 1s linear infinite; @keyframes spin { to { rotate: 1turn; } } }\n\tglow { opacity: 0.5; }\n\tnear { animation: near 1s; }\n}",
		);
		expect(Object.keys(read.theme.animations)).toEqual(["spin"]);
		expect(read.theme.customUtilities.map((u) => u.name)).toEqual(["animate-glow", "animate-near"]);
		expect(read.codes).toEqual(["RI-1047"]);
		expect(withCode(read, "RI-1047")).toEqual([expect.stringContaining("never defined")]);
	});

	it("warns of a near miss for an animation it declares, at any depth, but not one in a comment or a string", () => {
		const nested = readTheme("@animate {\n\tnear { &:hover { animation-name: near; } }\n}");
		expect(nested.codes).toEqual(["RI-1047"]);
		const quiet = readTheme(
			'@animate {\n\tglow { /* animation: none; */ content: "animation: x"; opacity: 0.5; }\n}',
		);
		expect(quiet.theme.customUtilities.map((u) => u.name)).toEqual(["animate-glow"]);
		expect(quiet.codes).toEqual([]);
	});

	it("is told by its own keyframes alone, the ones its reader reads", () => {
		// Which `@keyframes` are the entry's was answered twice: the claim counted
		// only the block's own, the reader lifted the last one at any depth. A
		// `@keyframes` in a nested rule passed the claim on the entry's own, then
		// was read as the entry's and dropped it (RI-1048).
		const nested = readTheme(
			"@animate {\n\tspin { animation: 1s linear infinite; @keyframes spin { to { rotate: 1turn; } } &:hover { @keyframes other { to { opacity: 0; } } } }\n}",
		);
		expect(nested.codes).toEqual([]);
		expect(nested.theme.animations.spin).toEqual({
			shorthand: "spin 1s linear infinite",
			keyframes: "to { rotate: 1turn; }",
		});
		// A `@keyframes` only in a nested rule is no entry's either way: the block
		// is a utility, and the near miss says so.
		const only = readTheme(
			"@animate {\n\tspin { animation: 1s linear infinite; &:hover { @keyframes spin { to { rotate: 1turn; } } } }\n}",
		);
		expect(ownEntries(only.theme, "animations")).toEqual({});
		expect(only.theme.customUtilities.map((u) => u.name)).toEqual(["animate-spin"]);
		expect(only.codes).toEqual(["RI-1047"]);
	});

	it("refuses keyframes named after something else (RI-1048)", () => {
		const { theme, codes } = readTheme(animation("shimmer", "shimmer 2s linear", "shimmy"));
		expect(codes).toEqual(["RI-1048"]);
		expect(ownEntries(theme, "animations")).toEqual({});
	});

	it("compiles keyframes with no name, and says Biome cannot read them (RI-1050)", async () => {
		// The name can only be the entry's, so the animation stands. The file no
		// longer parses in Biome, which is what the warning is for.
		const nameless = await compileStylesheet(SPIN.replace("@keyframes spin", "@keyframes"), [
			"animate-spin",
		]);
		expect(nameless.codes).toEqual(["RI-1050"]);
		expect(nameless.css).toBe((await compileStylesheet(SPIN, ["animate-spin"])).css);
	});

	it("gives a shorthand that names no animation the entry's name", async () => {
		// The only animation it can mean. Written out or left out, the name emits
		// the same bytes.
		const short = await compileStylesheet(SPIN.replace("spin 1s", "1s"), ["animate-spin"]);
		expect(short.codes).toEqual([]);
		expect(short.css).toBe((await compileStylesheet(SPIN, ["animate-spin"])).css);
	});

	it.each([
		"0.8s linear infinite backwards",
		"200ms var(--curve) both",
		"1s cubic-bezier(0.4, 0, 0.6, 1) infinite",
		"1s steps( 4 , end ) infinite",
		"-0.2s 1s linear(0, 0.25 75%, 1) alternate-reverse",
	])("takes nothing in a keyword or a function call for a name: %s", (value) => {
		const { theme, codes } = readTheme(animation("pop", value));
		expect(codes).toEqual([]);
		expect(theme.animations.pop.shorthand).toBe(`pop ${value}`);
	});

	it.each([
		["laoding 0.8s linear infinite", "laoding"],
		["1s, pulse 2s", "pulse"],
	])(
		"reports a shorthand that names another animation, rather than renaming it: %s",
		(value, other) => {
			// A typo is valid CSS: the class resolves and never runs the entry's own
			// keyframes.
			const read = readTheme(animation("loading", value, "loading"));
			expect(read.codes).toEqual(["RI-1049"]);
			expect(withCode(read, "RI-1049")).toEqual([expect.stringContaining(`names "${other}"`)]);
			expect(read.theme.animations.loading.shorthand).toBe(value);
		},
	);

	it.each([
		'--label: "@x {";',
		'background: url("a@2x.png");',
		"background: url(a@2x.png);",
		'--label: "@media x;";',
	])("reads its at-rules outside its strings: %s", (declaration) => {
		// An `@` in a quoted value is text. Read as an at-rule, `"@x {"` opened a
		// block that swallowed the keyframes, and `url("a@2x.png")` cut the
		// declarations after it out of the entry: both reported RI-1047 for an
		// animation that is complete. The unquoted retina URL is the same failure
		// without a string to hide behind: an at-keyword is `@` + an identifier,
		// and no identifier starts with a digit, so `@2x` is not an at-rule either.
		const { animations, codes } = parseAnimateBody(
			`spin { ${declaration} animation: 1s linear; @keyframes spin { to { opacity: 0; } } }`,
		);
		expect(codes).toEqual([]);
		expect(animations.spin).toEqual({
			shorthand: "spin 1s linear",
			keyframes: "to { opacity: 0; }",
		});
	});

	it("reads its body's comments as nothing", () => {
		const { animations, codes } = parseAnimateBody(
			"\n\t/* motion */\n\tspin {\n\t\tanimation: spin 1s linear infinite;\n\t\t@keyframes spin {\n\t\t\t/* frame */\n\t\t\tfrom { transform: rotate(0deg); }\n\t\t\tto { transform: rotate(360deg); }\n\t\t}\n\t}\n",
		);
		expect(codes).toEqual([]);
		expect(animations.spin.keyframes).toContain("transform: rotate(0deg)");
	});

	it("drops a fragment with no colon, even one that carries a block", () => {
		// A keyless fragment must never register, whatever block follows it.
		const { animations } = parseAnimateBody(
			"stray { from { opacity: 0; } }\nfade { animation: fade 1s ease; @keyframes fade { from { opacity: 0; } to { opacity: 1; } } }",
		);
		expect(Object.keys(animations)).toEqual(["fade"]);
	});
});

describe("an @animate name", () => {
	it("is read in any script CSS reads, and refused where no class scanner can read it", async () => {
		// `ふわっ` is a CSS identifier: it names a @keyframes rule, a custom
		// property and a class. The ASCII `\w` test dropped the entry with no
		// warning, so the class resolved to nothing and nothing said why.
		//
		// `🌀` is an identifier to the CSS tokenizer and not a name any reader of
		// a class can find: the markup scanner reads `class="animate-🌀"` as the
		// truncated `animate-`, so the entry used to emit a rule nothing could ever
		// match. It is held to the predicate every other directive's keys are, and
		// reported (RI-1035) rather than compiled in silence.
		const { animations, warnings, codes } = parseAnimateBody(
			"ふわっ { animation: ふわっ 1s ease; @keyframes ふわっ { from { opacity: 0; } to { opacity: 1; } } }\n🌀 { animation: 🌀 1s linear; @keyframes 🌀 { to { rotate: 360deg; } } }",
		);
		expect(Object.keys(animations)).toEqual(["ふわっ"]);
		expect(codes).toEqual(["RI-1035"]);
		expect(withCode(warnings, "RI-1035")).toEqual([
			expect.stringContaining('Invalid @animate entry key "🌀"'),
		]);

		// Through a whole build: the token, the keyframes and the class.
		const compiled = await compileStylesheet(
			entry(
				"@animate {\n\tふわっ { animation: ふわっ 1s ease; @keyframes ふわっ { from { opacity: 0; } to { opacity: 1; } } }\n}\n",
			),
			["animate-ふわっ"],
		);
		expect(compiled.codes).toEqual([]);
		expect(compiled.css).toContain("--animate-ふわっ: ふわっ 1s ease;");
		expect(compiled.css).toContain("@keyframes ふわっ");
		expectRules(compiled.css, ["animate-ふわっ"]);
		// And it is CSS a parser accepts, not just text written: lightningcss
		// throws on a rule it cannot parse, and keeps the name it read.
		expect(parsed(compiled.css)).toContain("@keyframes ふわっ");
	});

	it.each(["ふわっ", "café", "spin"])(
		"with a block after its value is reported, whatever its script: %s",
		(name) => {
			const { animations, removals, warnings, codes } = parseAnimateBody(
				`${name}: ${name} 1s ease { to { opacity: 0; } }`,
			);
			expect(animations).toEqual({});
			expect(removals).toEqual([]);
			expect(codes).toEqual(["RI-1053"]);
			expect(withCode(warnings, "RI-1053")).toEqual([
				expect.stringContaining(`entry "${name}" is followed by a { … } block`),
			]);
		},
	);
});

describe("an @animate shorthand", () => {
	it("reads its keywords in any case, so `LINEAR` names no animation", () => {
		const { animations, codes } = parseAnimateBody(
			"spin { animation: 1s LINEAR infinite; @keyframes spin { to { top: 0; } } }",
		);
		expect(codes).toEqual([]);
		expect(animations.spin.shorthand).toBe("spin 1s LINEAR infinite");
	});

	it("reads `@KEYFRAMES` as the at-rule it is", () => {
		const { animations, codes } = parseAnimateBody(
			"spin { ANIMATION: 1s linear; @KEYFRAMES spin { to { top: 0; } } }",
		);
		expect(codes).toEqual([]);
		expect(animations.spin).toBeDefined();
	});
});

describe("an @animate removal", () => {
	// What a removal does to the theme is the resolver's rule for every row
	// that takes one (directives/resolver.test.ts); where the body reads one is
	// this one's.
	it("takes `name: initial` at the top of a body, and never `!important` inside keyframes", () => {
		const { animations, removals, codes } = parseAnimateBody(
			"old: initial;\nfade {\n\tanimation: fade 1s ease;\n\t@keyframes fade {\n\t\tfrom { opacity: 0 !important; }\n\t\tto { opacity: 1; }\n\t}\n}",
		);
		expect(codes).toEqual([]);
		expect(removals).toEqual([{ key: "old", written: "old" }]);
		expect(animations.fade.keyframes).toContain("opacity: 0 !important;");
	});
});

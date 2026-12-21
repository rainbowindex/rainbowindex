/**
 * Where a Tailwind entry's `@keyframes` go (migrate/keyframes.ts): into the
 * `@animate` entry of the token that uses them, kept in the file where its own
 * rules name them, and reported — or settled by a caller that has the files —
 * where an imported stylesheet might.
 */

import { describe, expect, test } from "vitest";
import { migrateTailwindCSS } from "../../src/migrate/tailwind.js";
import { occurrences } from "../helpers/kit/text.js";
import { compiled, expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("@keyframes", () => {
	test("keyframes no token uses stay in the file", () => {
		const result = migrate(`@import "tailwindcss";
@keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-100%); } }
.ticker { animation: marquee 20s linear infinite; }`);
		expect(result.css).toContain("@keyframes marquee {");
		expect(result.css).toContain(".ticker { animation: marquee 20s linear infinite; }");
	});

	test("keyframes named apart from their token are joined under the token's name", () => {
		// The shorthand is renamed with the keyframes: `fadeIn` left in it under
		// `fade-in` would make `animate-fade-in` run nothing (RI-1049).
		const result = migrate(`@theme { --animate-fade-in: fadeIn 0.5s ease-out; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }`);
		expect(result.css).toContain("animation: fade-in 0.5s ease-out;");
		expect(result.css).toContain("@keyframes fade-in {");
		expect(result.css).not.toContain("fadeIn");
		const migrated = expectMigrated(result.css, { resolves: ["animate-fade-in"] });
		expect(compiled(migrated, ["animate-fade-in"]).css).toContain("@keyframes fade-in");
	});

	test("keyframes the file's own rules name stay, beside the entry that took a copy", () => {
		// `@animate` emits its keyframes only where the token is used, and
		// `.ticker` does not use it.
		const result = migrate(`@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }
.ticker { animation: marquee 20s linear infinite; }`);
		expect(occurrences(result.css, "@keyframes marquee {")).toBe(2);
		expect(result.css).toMatch(/@animate \{\n\tmarquee \{/);
	});

	test("a word of a comma list names its keyframes, and the list keeps its commas", () => {
		const result = migrate(`@theme { --animate-x: fade,slide 2s; }
@keyframes fade { from { opacity: 0; } }`);
		expectSteps(result, []);
		expect(result.css).toContain("animation: x,slide 2s;");
		expect(result.css).toContain("@keyframes x {");
	});

	test("a non-ASCII keyframes name is read like any other", () => {
		// The keep test split on `[^\w-]+`, which matches every character of
		// `ふわっ`, so the name was never in the set and the keyframes were
		// removed although the rule beside them animates with it.
		const result = migrate(`@theme { --animate-ふわっ: ふわっ 1s ease; }
@keyframes ふわっ { from { opacity: 0; } }
.card { animation: ふわっ 1s; }`);
		expect(occurrences(result.css, "@keyframes ふわっ {")).toBe(2);
		expect(result.css).toContain(".card { animation: ふわっ 1s; }");
	});

	test("keyframes removed under an import are reported, not dropped silently", () => {
		// The `animation:` may be in the imported stylesheet, which this
		// translation never reads. It may not answer, but it must say so.
		const result = migrate(`@import "tailwindcss";
@import "./components.css";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`);
		expect(occurrences(result.css, "@keyframes marquee {")).toBe(1);
		expectSteps(result, [
			{
				found: "@keyframes marquee",
				kind: "keyframes/imported-elsewhere",
				reason: "./components.css",
			},
		]);
	});

	test("nothing is reported when the entry imports no other stylesheet", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`);
		expectSteps(result, []);
	});

	test("a resolver that says the name is animated elsewhere keeps the keyframes", () => {
		// The conservative step above is what a translation with no filesystem can
		// say. A caller that has the files answers instead, and the rule in the
		// imported stylesheet keeps its keyframes.
		const result = migrate(
			`@import "tailwindcss";
@import "./components.css";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`,
			{ usesKeyframesElsewhere: (name) => name === "marquee" },
		);
		expect(occurrences(result.css, "@keyframes marquee {")).toBe(2);
		expectSteps(result, []);
	});

	test("a resolver that says nothing else animates with it takes the keyframes, silently", () => {
		const result = migrate(
			`@import "tailwindcss";
@import "./components.css";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`,
			{ usesKeyframesElsewhere: () => false },
		);
		expect(occurrences(result.css, "@keyframes marquee {")).toBe(1);
		expect(result.css).toMatch(/@animate \{\n\tmarquee \{/);
		expectSteps(result, []);
	});

	test("the resolver is asked only about a name the entry itself does not name", () => {
		// `.ticker` names it, so the keyframes stay whatever a resolver would say —
		// and asking would be asking a question already answered.
		const asked: string[] = [];
		migrateTailwindCSS(
			`@import "./components.css";
@theme { --animate-marquee: marquee 20s; --animate-fade: fade 1s; }
@keyframes marquee { to { transform: translateX(-100%); } }
@keyframes fade { to { opacity: 1; } }
.ticker { animation: marquee 20s; }`,
			{
				usesKeyframesElsewhere: (name) => {
					asked.push(name);
					return false;
				},
			},
		);
		expect(asked).toEqual(["fade"]);
	});

	test("keyframes inside @theme that no token uses are carried out of it", () => {
		const result = migrate(`@theme {
	--animate-spin: spin 1s linear infinite;
	@keyframes spin { to { rotate: 360deg; } }
	@keyframes wobble { 50% { rotate: 3deg; } }
}`);
		expect(result.css).toMatch(/@animate \{\n\tspin \{/);
		expect(result.css).toContain("@keyframes wobble {");
		expect(occurrences(result.css, "@keyframes spin {")).toBe(1);
		expectSteps(result, []);
	});

	test("a keyframes body keeps its blocks' nesting, one tab a level, wherever it lands", () => {
		// `stray` closes a block on the line that opened it, so its `}` meets no
		// open block, and stays at the body's own level.
		const result = migrate(`@theme {
  --animate-wiggle: wiggle 1s infinite;
  @keyframes wiggle {
    0%,
    100% {
      rotate: -3deg;
    }
  }
  @keyframes stray {
    from { opacity: 1;
    } to {
      opacity: 0;
    }
  }
}`);
		expect(result.css).toContain(
			"\t\t@keyframes wiggle {\n\t\t\t0%,\n\t\t\t100% {\n\t\t\t\trotate: -3deg;\n\t\t\t}\n\t\t}",
		);
		expect(result.css).toContain(
			"@keyframes stray {\n\tfrom { opacity: 1;\n\t} to {\n\t\topacity: 0;\n\t}\n}",
		);
	});
});

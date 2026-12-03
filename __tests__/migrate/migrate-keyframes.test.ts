/**
 * Where a Tailwind entry's `@keyframes` go (migrate/keyframes.ts): into the
 * `@animate` entry of the token that uses them, kept in the file where its own
 * rules name them, and reported — or settled by a caller that has the files —
 * where an imported stylesheet might.
 */

import { describe, expect, test } from "vitest";
import { migrateTailwindCSS } from "../../src/migrate/tailwind.js";
import { compiled, expectMigrated, migrate, expectStep } from "./helpers.js";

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
		expectMigrated(result.css, { resolves: ["animate-fade-in"] });
		expect(compiled(result.css, ["animate-fade-in"]).css).toContain("@keyframes fade-in");
	});

	test("keyframes the file's own rules name stay, beside the entry that took a copy", () => {
		// `@animate` emits its keyframes only where the token is used, and
		// `.ticker` does not use it.
		const result = migrate(`@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }
.ticker { animation: marquee 20s linear infinite; }`);
		expect(result.css.match(/@keyframes marquee \{/g)).toHaveLength(2);
		expect(result.css).toMatch(/@animate \{\n\tmarquee \{/);
	});

	test("a word of a comma list names its keyframes, and the list keeps its commas", () => {
		const result = migrate(`@theme { --animate-x: fade,slide 2s; }
@keyframes fade { from { opacity: 0; } }`);
		expect(result.manual).toEqual([]);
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
		expect(result.css.match(/@keyframes ふわっ \{/g)).toHaveLength(2);
		expect(result.css).toContain(".card { animation: ふわっ 1s; }");
	});

	test("keyframes removed under an import are reported, not dropped silently", () => {
		// The `animation:` may be in the imported stylesheet, which this
		// translation never reads. It may not answer, but it must say so.
		const result = migrate(`@import "tailwindcss";
@import "./components.css";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`);
		expect(result.css.match(/@keyframes marquee \{/g)).toHaveLength(1);
		expectStep(result, "@keyframes marquee", { kind: "keyframes/imported-elsewhere" });
		expect(result.manual[0].reason).toContain("./components.css");
	});

	test("nothing is reported when the entry imports no other stylesheet", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`);
		expect(result.manual).toEqual([]);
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
		expect(result.css.match(/@keyframes marquee \{/g)).toHaveLength(2);
		expect(result.manual).toEqual([]);
	});

	test("a resolver that says nothing else animates with it takes the keyframes, silently", () => {
		const result = migrate(
			`@import "tailwindcss";
@import "./components.css";
@theme { --animate-marquee: marquee 20s linear infinite; }
@keyframes marquee { to { transform: translateX(-100%); } }`,
			{ usesKeyframesElsewhere: () => false },
		);
		expect(result.css.match(/@keyframes marquee \{/g)).toHaveLength(1);
		expect(result.css).toMatch(/@animate \{\n\tmarquee \{/);
		expect(result.manual).toEqual([]);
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
		expect(result.css.match(/@keyframes spin \{/g)).toHaveLength(1);
		expect(result.manual).toEqual([]);
	});
});

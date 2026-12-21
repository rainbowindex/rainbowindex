/**
 * A brace group in a class list, through the builds that decide what it does: a
 * real `vite build` and a real PostCSS run, which is all a bundler with no plugin
 * of its own has.
 *
 * `hover:{underline p-4}` looks like it styles the element, so what's held here
 * is the whole of what happens to it. Nothing rewrites the markup, the build says
 * so with RI-1413 and emits no rule, and the 2 spellings that do work, the classes
 * written out and `@apply hover:(…)`, come out of the same build.
 *
 * The Vite entry opens with `@import "rainbowindex"`, which the linked app
 * resolves through the package's `style` export to the built `dist/index.css`, so
 * that half runs only where it is built.
 */

import { describe, expect, it } from "vitest";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import { readRules } from "../helpers/engine/compiled-css.js";
import { codesOf, withCode } from "../helpers/kit/diagnostics.js";
import { describeOnBuild } from "../helpers/checkout/dist.js";
import { runPostcss } from "../helpers/engine/postcss.js";
import { entry, testProject } from "../helpers/fs/test-project.js";
import { linkedViteApp, viteBuild } from "./vite-app.js";

/** The words a browser's `classList` holds for an element with this `class` attribute. */
const classList = (attribute: string): string[] => attribute.trim().split(/\s+/);

/** The class attribute of the element with this id, in the page `html`. */
function classOf(html: string, id: string): string {
	const found = new RegExp(`id="${id}" class="([^"]*)"`).exec(html);
	if (found === null) throw new Error(`No element #${id} in the page.`);
	return found[1];
}

/** Whether a rule of `css` has the class `name` in its selector, and not a longer class it begins. */
function hasRuleOn(css: string, name: string): boolean {
	return readRules(css).some(({ selector }) => hasRuleFor(selector, name));
}

/** The declarations of the rule on `selector`, at any depth, by property. */
const declaredOn = (css: string, selector: string) =>
	readRules(css).find((rule) => rule.selector === selector)?.own;

/** What `@apply hover:(underline p-2)` gives `.link` on hover. */
const LINK_HOVER = {
	"text-decoration-line": "underline",
	padding: "calc(2 * var(--spacing))",
};

const PAGE = `<!doctype html><html><body>
<a id="group" class="hover:{underline p-4} block">grouped</a>
<a id="written" class="hover:underline hover:p-4 block">written out</a>
<a id="applied" class="link">applied</a>
<script type="module" src="/src/main.ts"></script>
</body></html>`;

const describeBuilt = describeOnBuild({ reads: ["dist/index.css"] });

describeBuilt("a brace group through `vite build`", { timeout: 60_000 }, () => {
	const app = () =>
		linkedViteApp({
			"index.html": PAGE,
			"src/styles.css": entry(
				`@spacing {\n\tbase: 0.25rem;\n}\n.link {\n\t@apply hover:(underline p-2);\n}\n`,
			),
			"src/main.ts": `import "./styles.css";\ndocument.body.dataset.note = "sm:{flex}";\n`,
		});
	/**
	 * The one build of {@link app} the suite reads: what it wrote is text, so
	 * each test reads the same answer, and the project it was built in may go
	 * with the first test that asked.
	 */
	let built: ReturnType<typeof viteBuild> | undefined;
	const build = (): ReturnType<typeof viteBuild> => {
		built ??= viteBuild(app());
		return built;
	};

	it("reaches the page as written, and matches no rule", async () => {
		const { html, css } = await build();
		const attribute = classOf(html, "group");
		expect(attribute).toBe("hover:{underline p-4} block");
		expect(classList(attribute)).toEqual(["hover:{underline", "p-4}", "block"]);
		for (const word of ["hover:{underline", "p-4}"]) expect(hasRuleOn(css, word), word).toBe(false);
	});

	it("is reported, with the classes to write", async () => {
		const { codes, warnings } = await build();
		expect(codes).toEqual(["RI-1413"]);
		const [said] = withCode(warnings, "RI-1413");
		expect(said).toContain("index.html");
		expect(said).toContain("Write `hover:underline hover:p-4`.");
	});

	it("emits no rule for a word inside it, and none for its prefix", async () => {
		const { css } = await viteBuild(
			linkedViteApp({
				"index.html": `<!doctype html><html><body><a id="x" class="hover:{p-4 p-7 underline}">x</a><script type="module" src="/src/main.ts"></script></body></html>`,
				"src/styles.css": entry(`@spacing {\n\tbase: 0.25rem;\n}\n`),
				"src/main.ts": `import "./styles.css";\n`,
			}),
		);
		// `p-7` is a word the browser reads whole. With a rule, it would pad the
		// element at rest.
		for (const name of ["p-7", "p-4", "underline", "hover:p-4", "hover:p-7", "hover:underline"]) {
			expect(hasRuleOn(css, name), name).toBe(false);
		}
	});

	it("leaves a string the scan can't tie to a class list alone, and says nothing of it", async () => {
		const { js, css } = await build();
		expect(js).toContain("sm:{flex}");
		expect(hasRuleOn(css, "flex")).toBe(false);
		expect(hasRuleOn(css, "sm:flex")).toBe(false);
	});

	it("works written out: each word of the page has its rule", async () => {
		const { html, css } = await build();
		const words = classList(classOf(html, "written"));
		expect(words).toEqual(["hover:underline", "hover:p-4", "block"]);
		for (const word of words) expect(hasRuleOn(css, word), word).toBe(true);
		expect(readRules(css).map(({ selector }) => selector)).toEqual(
			expect.arrayContaining([".hover\\:underline:hover", ".hover\\:p-4:hover"]),
		);
	});

	it("works in `@apply`, with no other step", async () => {
		const { html, css } = await build();
		expect(classOf(html, "applied")).toBe("link");
		expect(declaredOn(css, ".link:hover")).toEqual(LINK_HOVER);
	});
});

describe("a brace group through PostCSS alone", () => {
	const SOURCE = { "src/App.tsx": `<a className="hover:{underline p-4} block" />` };

	it("is reported as it is under Vite, and emits no rule", async () => {
		const { css, warnings } = await runPostcss(entry(), { cwd: testProject(SOURCE) });
		expect(codesOf(warnings)).toEqual(["RI-1413"]);
		expect(warnings[0]).toContain("Write `hover:underline hover:p-4`.");
		for (const name of ["hover:underline", "hover:p-4", "underline", "p-4"]) {
			expect(hasRuleOn(css, name), name).toBe(false);
		}
		expect(hasRuleOn(css, "block")).toBe(true);
	});

	it("leaves `@apply`'s form working", async () => {
		const { css } = await runPostcss(entry(`.link {\n\t@apply hover:(underline p-2);\n}\n`), {
			cwd: testProject(SOURCE),
		});
		expect(declaredOn(css, ".link:hover")).toEqual(LINK_HOVER);
	});
});

/**
 * RI-1002 accuses a class of being a typo, so it must only fire for classes the
 * user wrote by hand. Scanning reads whole files, prose comments included.
 */
import { describe, expect, test } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { compileStylesheet, scannedBuild } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

const UNKNOWN = "xyzunknown-[notavalue]";

/** Compile `css` against a project whose one source file is `app`. */
const scanned = (css: string, app: string) => scannedBuild(css, { "src/app.tsx": app });

describe("RI-1002 provenance", () => {
	test("stays silent for a bracket token found in a code comment", async () => {
		const compiled = await scanned(
			entry(),
			'// Arbitrary variants ([&>p], min-[437px]) form an unbounded memo cache.\nexport const A = () => <div className="p-4">hi</div>;\n',
		);
		expect(withCode(compiled, "RI-1002")).toEqual([]);
	});

	test("still reports a class written in @source inline", async () => {
		const compiled = await scanned(entry(`@source inline("${UNKNOWN}");`), "export const A = 1;\n");
		expect(withCode(compiled, "RI-1002")).toEqual([expect.stringContaining(UNKNOWN)]);
	});

	test("still reports a class written in @apply", async () => {
		const compiled = await scanned(entry(`.x { @apply ${UNKNOWN}; }`), "export const A = 1;\n");
		expect(withCode(compiled, "RI-1002")).toEqual([expect.stringContaining(UNKNOWN)]);
	});

	test("compileProject separates its class list from its scanned sources", async () => {
		const fromSources = await compileStylesheet(entry(), [], {
			sources: [{ path: "a.tsx", content: `// see min-[437px] and ${UNKNOWN}` }],
		});
		expect(withCode(fromSources, "RI-1002")).toEqual([]);

		const listed = await compileStylesheet(entry(), [UNKNOWN]);
		expect(withCode(listed, "RI-1002")).toEqual([expect.stringContaining(UNKNOWN)]);
	});

	test("compile() without an authored set treats every class as authored", () => {
		expect(withCode(compileClasses([UNKNOWN]), "RI-1002")).toEqual([
			expect.stringContaining(UNKNOWN),
		]);
	});

	test("one class compiled under both provenances warns once, not never", () => {
		// One compiler for both: the memo is shared across compiles, and
		// provenance must not be baked into it.
		const compiler = createCompiler();
		const scannedOnly = compiler.compile([UNKNOWN], shippedDefaults(), {
			authored: new Set<string>(),
		});
		expect(withCode(scannedOnly, "RI-1002")).toEqual([]);
		const authoredToo = compiler.compile([UNKNOWN], shippedDefaults(), {
			authored: new Set([UNKNOWN]),
		});
		expect(withCode(authoredToo, "RI-1002")).toEqual([expect.stringContaining(UNKNOWN)]);
	});
});

/**
 * The repository checks out LF on every platform, and the files whose bytes are
 * compared are LF on disk.
 *
 * Three checks here compare bytes, and a CRLF working tree fails all three with
 * a message that blames the wrong thing: the golden fixtures against freshly
 * compiled CSS, every generated file against what its generator writes (the
 * registry, `scripts/generators.mjs`, lists them), and
 * `scripts/public-api.mjs --check`, which splits
 * `public-api.txt` on "\n" and so reports every recorded name as removed or
 * renamed. A `core.autocrlf=true` install, the Windows default, converts every
 * tracked file on checkout unless `.gitattributes` tells git to keep LF.
 *
 * So this holds both halves: the rule that makes git write LF, and the bytes it
 * protects. The second half is what fails in a tree checked out before the
 * rule took effect, where the first half passes.
 */

import { describe, expect, it } from "vitest";
import { GENERATORS } from "../../scripts/generators.mjs";
import { holdKnown } from "../helpers/checkout/policy.js";
import { readRepoFile, repoFiles } from "../helpers/checkout/repo.js";

interface Rule {
	readonly pattern: string;
	readonly attributes: readonly string[];
}

/**
 * The subset of the `.gitattributes` grammar this file uses: one pattern and
 * its attributes per line, `#` comments, blank lines. A macro definition
 * (`[attr]…`) or a quoted pattern would change what the patterns below mean, so
 * it throws rather than reading past it.
 */
function readRules(): Rule[] {
	const text = readRepoFile(".gitattributes");
	const rules: Rule[] = [];
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("#")) continue;
		if (trimmed.startsWith("[") || trimmed.startsWith('"')) {
			throw new Error(`unsupported .gitattributes line: ${trimmed}`);
		}
		const [pattern, ...attributes] = trimmed.split(/\s+/);
		rules.push({ pattern, attributes });
	}
	return rules;
}

/** The files a byte-for-byte comparison reads, relative to the checkout's root. */
const BYTE_COMPARED: readonly string[] = [
	"public-api.txt",
	...GENERATORS.flatMap((generator) => generator.writes),
	...repoFiles("**/*", { under: "__tests__/golden/fixtures" }),
];

describe(".gitattributes", () => {
	it("asks git for LF in the index and on checkout, for every path", () => {
		// `text=auto` alone still honours `core.autocrlf=true`; `eol=lf` is what
		// makes the checkout LF on a Windows install too.
		const covering = readRules().filter((rule) => rule.pattern === "*");
		for (const attribute of ["text=auto", "eol=lf"]) {
			expect(
				covering.some((rule) => rule.attributes.includes(attribute)),
				`no "* … ${attribute}" rule`,
			).toBe(true);
		}
	});

	it("has no rule that unsets text or asks for CRLF", () => {
		// git applies the last matching line, so a rule added below the one above
		// can undo it for the paths it matches.
		const undoing = ["-text", "!text", "text=false", "eol=crlf"];
		for (const rule of readRules()) {
			expect(
				rule.attributes.filter((attribute) => undoing.includes(attribute)),
				rule.pattern,
			).toEqual([]);
		}
	});

	it("leaves no CR in the files a byte comparison reads", () => {
		// So a list that stops being read cannot pass this by reading nothing:
		// the API record, a generated file and a golden fixture.
		holdKnown(BYTE_COMPARED, [
			"public-api.txt",
			"src/diagnostic-codes.generated.ts",
			"__tests__/golden/fixtures/apply-and-custom/expected.css",
		]);
		const converted = BYTE_COMPARED.filter((path) => readRepoFile(path).includes("\r"));
		// A converted working tree, not a bad commit — every index copy is LF.
		// Re-clone, or `git add --renormalize .`, now that the rule is in place.
		expect(converted).toEqual([]);
	});
});

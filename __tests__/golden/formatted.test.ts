/**
 * A formatter cannot change what a stylesheet means.
 *
 * The 1.0 gate (docs/stability.md) is that a directive file formats under
 * Prettier and Oxfmt with no ignore rule. "Formats" is two claims: the
 * formatter parses the file, and what it writes compiles to the same
 * stylesheet. A formatter that reflows `hairline: theme-282/52` — one colour at
 * 52% alpha — into `theme-282 / 52` must not turn it into a light/dark pair
 * whose dark half is `var(--color-52)`; one that lower-cases `DEFAULT:` must not
 * make a bare `rounded` stop resolving, which is why the bare key is written
 * `--DEFAULT`. Both would still compile and warn about nothing, so only a
 * compile can tell.
 *
 * So each formatter, at its defaults, runs over a copy of every golden fixture
 * and of the shipped sheets in `src/styles/` — laid out as in the repository, so
 * a fixture's relative import of a shipped sheet reads the formatted one — and
 * each fixture and each sheet is compiled from the copy and compared with its
 * compile from the repository. Biome runs too: it is the formatter this
 * repository uses, with only `tailwindDirectives` on, which `@apply` and
 * `@utility` need in any spelling.
 *
 * The two compiles are compared as CSS, not as bytes: Lightning CSS prints
 * both, so a formatter's indentation inside a rule or comment the compiler
 * passes through is not a difference, and a changed value or a missing rule is.
 * They are compared by their theme and their diagnostics too, because a token no
 * class asks for is pruned from both stylesheets: a shipped sheet compiled with
 * no sources writes almost none of its colours, so a formatter could lose every
 * one of them and the CSS would still match.
 *
 * Where a formatter falls short today, the shortfall is recorded in `REJECTS`
 * and `CHANGES` rather than skipped. Each entry is a work item of the gate, and
 * the suite fails both when a new one appears and when a recorded one goes
 * away, so the record stays the truth.
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as prettier from "prettier";
import { globSync } from "tinyglobby";
import { beforeAll, describe, expect, it } from "vitest";
import { normalized } from "../helpers/kit/css-parse.js";
import { REPO_ROOT, repoPath } from "../helpers/checkout/repo.js";
import { testProject } from "../helpers/fs/test-project.js";
import {
	type CompiledReading,
	compileSheet,
	FIXTURES,
	FIXTURES_DIR,
	readFixture,
} from "./fixtures.js";

const STYLES = "src/styles";
const SHEETS = globSync("**/*.css", { cwd: repoPath(STYLES) }).sort();

/** Strip ANSI colour so a formatter's diagnostic reads as text. */
const plain = (text: string): string =>
	// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI is the point.
	text.replace(/\u001b\[[0-9;]*m/g, "");

/**
 * A native formatter's run: `binary` with `args`, the CSS on stdin, from `cwd`.
 * Throws with the formatter's diagnostic when it cannot parse the input.
 */
function runBinary(binary: string, args: readonly string[], css: string, cwd: string): string {
	try {
		return execFileSync(binary, args, {
			cwd,
			input: css,
			encoding: "utf8",
			stdio: ["pipe", "pipe", "pipe"],
		});
	} catch (error) {
		const { stdout, stderr } = error as { stdout?: string; stderr?: string };
		throw new Error(plain(`${stderr ?? ""}${stdout ?? ""}`).trim());
	}
}

/** One formatter the gate holds the syntax to. */
interface FormatterRun {
	/**
	 * The native binary it runs as, when it is one: a platform without it is a
	 * skip, not a failure.
	 */
	readonly binary?: string;
	/**
	 * `css` as the formatter writes it, run from `cwd` so no configuration or
	 * ignore file of this repository is in play. Throws with the formatter's
	 * diagnostic when it cannot parse the input.
	 */
	format(css: string, cwd: string): Promise<string>;
}

const OXFMT = repoPath("node_modules/.bin/oxfmt");
const BIOME = repoPath("node_modules/.bin/biome");

/** Every formatter the gate names, and how each one runs. */
const FORMATTERS = {
	prettier: { format: (css) => prettier.format(css, { parser: "css" }) },
	oxfmt: {
		binary: OXFMT,
		format: async (css, cwd) => runBinary(OXFMT, ["--stdin-filepath=input.css"], css, cwd),
	},
	biome: {
		binary: BIOME,
		format: async (css, cwd) =>
			runBinary(BIOME, ["format", "--stdin-file-path=input.css"], css, cwd),
	},
} as const satisfies Record<string, FormatterRun>;

type Formatter = keyof typeof FORMATTERS;

/**
 * Stylesheets each formatter refuses to parse today, by path from the
 * repository root. A rejected file stays unformatted in the copy, so the
 * compile comparison below still runs for whatever imports it.
 */
const REJECTS: Record<Formatter, Record<string, string>> = {
	prettier: {},
	oxfmt: {},
	biome: {},
};

/** Fixtures (by name) and shipped sheets (by path) whose compile a formatter changes today. */
const CHANGES: Record<Formatter, Record<string, string>> = {
	prettier: {},
	oxfmt: {},
	biome: {},
};

/** A theme as plain data, without the spacing a formatter adds inside a value. */
const unspaced = (theme: CompiledReading["theme"]): unknown =>
	JSON.parse(
		JSON.stringify(theme, (_key, value: unknown) => {
			if (value instanceof Map || value instanceof Set) return [...value];
			return typeof value === "string" ? value.replace(/\s+/g, "") : value;
		}),
	);

/**
 * A compile, as far as what it means: the part two formatted copies must share.
 * Both sides' CSS is printed by one printer, so only a difference in meaning remains.
 */
const meaningOf = ({ css, codes, theme }: CompiledReading) => ({
	css: normalized(css),
	codes,
	theme: unspaced(theme),
});

/** Each formatter's copy, and the empty directory it runs from, side by side. */
const scratch = testProject();

/** What each formatter's copy is compared on: every fixture, and every shipped sheet on its own. */
const CASES: readonly { name: string; compile: (root: string) => Promise<CompiledReading> }[] = [
	...FIXTURES.map((name) => ({
		name,
		compile: (root: string) => readFixture(join(root, relative(REPO_ROOT, FIXTURES_DIR), name)),
	})),
	...SHEETS.map((sheet) => ({
		name: `${STYLES}/${sheet}`,
		compile: (root: string) => compileSheet(join(root, STYLES), sheet),
	})),
];

/** Each case compiled from the repository: once, whichever formatter's copy asks first. */
const baselines = new Map<string, Promise<CompiledReading>>();

function baseline({ name, compile }: (typeof CASES)[number]): Promise<CompiledReading> {
	let compiled = baselines.get(name);
	if (compiled === undefined) {
		compiled = compile(REPO_ROOT);
		baselines.set(name, compiled);
	}
	return compiled;
}

for (const [formatter, run] of Object.entries(FORMATTERS) as [Formatter, FormatterRun][]) {
	const { binary } = run;
	const missing = binary !== undefined && !existsSync(binary);
	const title = missing
		? `formatted by ${formatter} — skipped: ${binary} is not installed on this platform`
		: `formatted by ${formatter}`;
	describe.skipIf(missing)(title, () => {
		/** The copy's root, laid out like the repository's. */
		let copy: string;
		const rejected: Record<string, string> = {};

		beforeAll(async () => {
			copy = join(scratch, formatter);
			const cwd = join(scratch, `${formatter}-cwd`);
			cpSync(FIXTURES_DIR, join(copy, relative(REPO_ROOT, FIXTURES_DIR)), { recursive: true });
			cpSync(repoPath(STYLES), join(copy, STYLES), { recursive: true });
			mkdirSync(cwd);
			// Biome finds no configuration above a temporary directory, and parses
			// `@apply` and `@utility` only with this on. It is a parser option, not
			// an ignore rule.
			writeFileSync(
				join(cwd, "biome.json"),
				JSON.stringify({ css: { parser: { tailwindDirectives: true } } }),
			);
			const files = globSync("**/*.css", { cwd: copy, ignore: ["**/expected.css"] }).sort();
			for (const file of files) {
				try {
					writeFileSync(
						join(copy, file),
						await run.format(readFileSync(join(copy, file), "utf8"), cwd),
					);
				} catch (error) {
					rejected[file] = (error as Error).message;
				}
			}
		}, 60_000);

		it("parses every stylesheet except the ones recorded", () => {
			expect(
				Object.keys(rejected).sort(),
				`${formatter} rejected:\n${Object.entries(rejected)
					.map(([file, message]) => `${file}: ${message}`)
					.join("\n\n")}`,
			).toEqual(Object.keys(REJECTS[formatter]).sort());
		});

		for (const sample of CASES) {
			const { name, compile } = sample;
			it(`${name} compiles to the same stylesheet, theme and diagnostics`, async () => {
				const [before, after] = (await Promise.all([baseline(sample), compile(copy)])).map(
					meaningOf,
				);
				if (name in CHANGES[formatter]) {
					expect(
						after,
						`${name} is recorded as changed by ${formatter} and now compiles the same — delete its CHANGES entry`,
					).not.toEqual(before);
				} else {
					expect(after, `${formatter} changes what ${name} compiles to`).toEqual(before);
				}
			});
		}
	});
}

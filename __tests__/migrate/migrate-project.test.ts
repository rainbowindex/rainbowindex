/**
 * The Tailwind migrator's IO half, `migrateProject`, run from source against
 * throwaway projects.
 *
 * `__tests__/artifacts/cli.test.ts` runs the built command end to end. These
 * pin what the command decides — what it refuses to overwrite, what it counts,
 * where it tells the translation the entry sits — without a build.
 */

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { resolveSourceFilesAsync } from "../../src/scanner/sources.js";
import { parsed } from "../helpers/cli.js";
import { captureTerminal } from "../helpers/console.js";
import { messagesOf, throwsDiagnostic } from "../helpers/diagnostics.js";
import { installedEngine } from "../helpers/package-layout.js";
import type { RiCode } from "../../src/diagnostics.js";
import { type ProjectFiles, read, testProject, entry } from "../helpers/test-project.js";

/** The running test's project on disk: package.json lists Tailwind, plus the given files. */
function project(files: ProjectFiles): string {
	return testProject(
		{ "package.json": JSON.stringify({ devDependencies: { tailwindcss: "^4.0.0" } }), ...files },
		{ perTest: true },
	);
}

const out = captureTerminal();

/** Whether `rel` exists under `root`. */
const exists = (root: string, rel: string): boolean => existsSync(join(root, rel));

/**
 * Run `rainbowindex migrate tailwind <argv>` in `root` as the command line runs
 * it, and answer what it said on stdout. Not the translation (`migrate` in
 * helpers.ts): the command around it.
 */
async function runMigrate(root: string, ...argv: string[]): Promise<{ summary: string }> {
	out.clear();
	await parsed(["migrate", "tailwind", ...argv]).runWith(cliContext(root, { stdio: out }));
	return { summary: out.logs.join("\n") };
}

/**
 * The message a run stops with: `code`, the stop the case expects — anything
 * else thrown, or nothing, fails the test, so a crash that happens to hold the
 * expected words cannot pass for a refusal.
 */
async function stopped(code: RiCode, root: string, ...argv: string[]): Promise<string> {
	const thrown = await runMigrate(root, ...argv).then(
		() => undefined,
		(err: unknown) => err,
	);
	expect(thrown).toEqual(throwsDiagnostic(code));
	return (thrown as Error).message;
}

/** The message a run stops with for an entry it refuses: RI-1624, the stop this command makes. */
const refusal = (root: string, ...argv: string[]): Promise<string> =>
	stopped("RI-1624", root, ...argv);

const ENTRY = `@import "tailwindcss";
@theme { --color-brand-500: oklch(0.6 0.2 330); }
.btn { color: red; }
`;

describe("--write", () => {
	test("a second run does not replace the backup with the migrated entry", async () => {
		const root = project({ "app/globals.css": ENTRY });
		await runMigrate(root, "--css", "app/globals.css", "--write");
		const migrated = read(root, "app/globals.css");

		// The Tailwind package is still in package.json, which says nothing about
		// the entry: the migrated one does not pass as a Tailwind one.
		expect(await refusal(root, "--css", "app/globals.css", "--write")).toContain(
			"doesn't look like a Tailwind v4 entry",
		);
		expect(read(root, "app/globals.css.tailwind.bak")).toBe(ENTRY);
		expect(read(root, "app/globals.css")).toBe(migrated);
	});

	test("an existing backup is never overwritten, whatever the entry holds now", async () => {
		const root = project({ "app/globals.css": ENTRY });
		await runMigrate(root, "--css", "app/globals.css", "--write");
		const edited = '@import "tailwindcss";\n@theme { --color-other: red; }\n';
		writeFileSync(join(root, "app/globals.css"), edited);

		expect(await stopped("RI-1604", root, "--css", "app/globals.css", "--write")).toContain(
			"app/globals.css.tailwind.bak already exists",
		);
		expect(read(root, "app/globals.css.tailwind.bak")).toBe(ENTRY);
		// Nothing was written: not the entry either.
		expect(read(root, "app/globals.css")).toBe(edited);
	});
});

describe("--dry-run", () => {
	test("writes nothing, and says what the run would write", async () => {
		const root = project({ "app/globals.css": ENTRY });
		const result = await runMigrate(root, "--css", "app/globals.css", "--write", "--dry-run");
		// The entry kept, then translated over, as `--write` without the dry run does.
		expect(out.logs.filter((line) => line.startsWith("[rainbowindex] Would write:"))).toEqual([
			"[rainbowindex] Would write: app/globals.css.tailwind.bak",
			"[rainbowindex] Would write: app/globals.css",
			"[rainbowindex] Would write: migration-report.md",
		]);
		expect(result.summary).toContain("Dry run: nothing was written.");
		expect(read(root, "app/globals.css")).toBe(ENTRY);
		expect(exists(root, "app/globals.css.tailwind.bak")).toBe(false);
		expect(exists(root, "migration-report.md")).toBe(false);
	});
});

describe("a Tailwind v3 entry", () => {
	const V3 = "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n.btn { @apply p-4; }\n";

	test("is refused as v3, not as already-migrated", async () => {
		// The refusal is right — this migrator reads a v4 theme — but telling
		// someone on v3 that their entry looks already-migrated sends them the
		// wrong way. The signals are named, and so is the way out.
		const root = project({
			"src/index.css": V3,
			"tailwind.config.js": 'module.exports = { content: ["./src/**/*.tsx"] };',
		});
		const refused = await refusal(root, "--css", "src/index.css");
		expect(refused).toContain("is a Tailwind v3 entry");
		expect(refused).toContain("`tailwind.config.js`");
		expect(refused).toContain("Upgrade the project to Tailwind v4 first");
		expect(refused).not.toContain("already migrated");
		expect(read(root, "src/index.css")).toBe(V3);
		expect(exists(root, "migration-report.md")).toBe(false);
	});

	test("is recognized by the config alone, and by the directives alone", async () => {
		const byConfig = project({
			"src/index.css": ".btn { color: red; }\n",
			"tailwind.config.ts": "export default {};",
		});
		expect(await refusal(byConfig, "--css", "src/index.css")).toContain("`tailwind.config.ts`");

		const byDirectives = project({ "src/index.css": V3 });
		const refused = await refusal(byDirectives, "--css", "src/index.css");
		expect(refused).toContain("`@tailwind` directives");
		expect(refused).not.toContain("tailwind.config");
	});

	test("a migrated entry still reads as already-migrated", async () => {
		const root = project({ "src/index.css": entry(".btn { color: red; }\n") });
		const refused = await refusal(root, "--css", "src/index.css");
		expect(refused).toContain("doesn't look like a Tailwind v4 entry");
		expect(refused).not.toContain("v3");
	});
});

describe("the summary and the report", () => {
	test("count directives only, and name the selector dark mode follows", async () => {
		const root = project({
			"src/app.css": `@import "tailwindcss";
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
@custom-variant stylus (@media (pointer: fine));
@theme { --color-brand: oklch(0.6 0.2 250); --my-own-thing: 4px; }
`,
		});
		const result = await runMigrate(root);
		// `@color` and `@custom`; the `:root` carry is not a directive.
		expect(result.summary).toContain("2 tokens across 2 directives");
		expect(result.summary).toContain("dark: follows [data-theme=dark]");
		const report = read(root, "migration-report.md");
		expect(report).not.toContain("__");
		expect(report).toContain("| `@custom` | 1 |");
		expect(report).toContain('`@color dark { variant: selector("[data-theme=dark]"); }`');
	});
});

describe("@source", () => {
	test("the migrated patterns find the files Tailwind scanned", async () => {
		const root = project({
			"src/app.css": '@import "tailwindcss";\n@source "../lib";\n@source "./components";\n',
			"lib/a.tsx": 'export const A = () => <div className="underline" />;\n',
			"src/main.tsx": 'export const M = () => <div className="flex" />;\n',
			"src/components/c.tsx": 'export const C = () => <div className="italic" />;\n',
		});
		const result = await runMigrate(root);
		expect(result.summary).toContain("0 things need a person.");

		const migrated = read(root, "src/app.rainbowindex.css");
		const { theme, sink } = analyzeProjectCSS(migrated);
		const warnings = messagesOf(sink);
		expect(warnings).toEqual([]);
		const scan = await resolveSourceFilesAsync([...theme.sources], root);
		expect(messagesOf(scan)).toEqual([]);
		expect(scan.files.map((file) => file.slice(root.length + 1)).sort()).toEqual([
			"lib/a.tsx",
			"src/components/c.tsx",
			"src/main.tsx",
		]);
	});
});

describe("@keyframes across files", () => {
	// `migrateTailwindCSS` reads one string and reports every keyframes an
	// `@animate` entry took when the entry imports a stylesheet it cannot read.
	// This command has the files, so it answers instead of reporting — and the
	// answer has to be right in both directions.
	const ENTRY_WITH_IMPORT = `@import "tailwindcss";
@import "./components.css";
@theme {
	--animate-marquee: marquee 20s linear infinite;
	--animate-fade: fade 1s ease;
}
@keyframes marquee { to { transform: translateX(-100%); } }
@keyframes fade { to { opacity: 1; } }
`;

	test("keyframes an imported stylesheet animates with are kept, not reported", async () => {
		const root = project({
			"src/app.css": ENTRY_WITH_IMPORT,
			"src/components.css": ".ticker { animation: marquee 20s linear infinite; }\n",
		});
		const result = await runMigrate(root, "--css", "src/app.css");
		const migrated = read(root, "src/app.rainbowindex.css");
		// `marquee` stays where the rule that runs it can reach it; `fade`, which
		// nothing over there animates with, goes into its `@animate` entry.
		expect(migrated).toContain("@keyframes marquee {");
		expect(migrated.match(/^@keyframes fade \{/gm)).toBeNull();
		expect(result.summary).toContain("0 things need a person.");
	});

	test("nothing is reported when the import animates with none of them", async () => {
		const root = project({
			"src/app.css": ENTRY_WITH_IMPORT,
			"src/components.css": ".card { color: red; }\n",
		});
		const result = await runMigrate(root, "--css", "src/app.css");
		const migrated = read(root, "src/app.rainbowindex.css");
		expect(migrated.match(/^@keyframes /gm)).toBeNull();
		expect(result.summary).toContain("0 things need a person.");
		expect(read(root, "migration-report.md")).not.toContain("@keyframes marquee");
	});

	test("an import it cannot read is reported, not answered with no", async () => {
		// Answering "nothing animates with it" for a stylesheet nobody read would
		// delete the keyframes: the migrated entry would lose both `@keyframes` and
		// the report mention neither. A run with anything unread supplies no
		// resolver, so the translation's conservative step comes back — which is
		// the whole reason that step exists.
		const root = project({ "src/app.css": ENTRY_WITH_IMPORT });
		const result = await runMigrate(root, "--css", "src/app.css");
		expect(result.summary).toContain("2 things need a person.");
		const report = read(root, "migration-report.md");
		expect(report).toContain("@keyframes marquee");
		expect(report).toContain("@keyframes fade");
		expect(report).toContain("./components.css");
	});

	test("a remote import is unread too, though the inliner warns about nothing", async () => {
		// `url(…)` is left for the browser, correctly and without a warning, so a
		// command that decided this on the inliner's warnings would still guess.
		const root = project({
			"src/app.css": ENTRY_WITH_IMPORT.replace(
				'@import "./components.css";',
				'@import url("https://cdn.example.com/legacy.css");',
			),
		});
		const result = await runMigrate(root, "--css", "src/app.css");
		expect(result.summary).toContain("2 things need a person.");
		expect(read(root, "migration-report.md")).toContain("@keyframes marquee");
	});

	test("the entry's own Tailwind import is not an unread import", async () => {
		// It is skipped on purpose — reading Tailwind's own stylesheets costs a
		// megabyte to learn nothing — so it must not turn every project into the
		// conservative path. Here the import that matters was read, and answered.
		const root = project({
			"src/app.css": ENTRY_WITH_IMPORT,
			"src/components.css": ".ticker { animation: marquee 20s linear infinite; }\n",
		});
		const result = await runMigrate(root, "--css", "src/app.css");
		expect(result.summary).toContain("0 things need a person.");
		expect(read(root, "src/app.rainbowindex.css")).toContain("@keyframes marquee {");
	});
});

describe("checking the project's classes", () => {
	const SHADCN = `@import "tailwindcss";
@import "tw-animate-css";
@custom-variant dark (&:is(.dark *));
@theme { --color-brand: oklch(0.6 0.2 250); }
`;
	const APP = 'export const App = () => <p className="text-sm shadow-md bg-brand" />;\n';
	/** `tw-animate-css` as shadcn installs it: an import of the entry's own that resolves. */
	const TW_ANIMATE = {
		"node_modules/tw-animate-css/package.json": JSON.stringify({
			name: "tw-animate-css",
			style: "./dist/tw-animate.css",
			exports: { ".": { style: "./dist/tw-animate.css", default: "./dist/tw-animate.css" } },
		}),
		"node_modules/tw-animate-css/dist/tw-animate.css":
			"@keyframes enter { from { opacity: 0; } }\n",
	};

	test("is skipped, and said to be, when the preset does not resolve though another import does", async () => {
		// `tw-animate-css` is inlined whether the preset resolves or not, so
		// "something was inlined" cannot be the test: with rainbowindex not
		// installed yet it would report every class from Tailwind's scales as
		// not resolving.
		const root = project({ "src/index.css": SHADCN, "src/App.tsx": APP, ...TW_ANIMATE });
		const result = await runMigrate(root, "src/**/*.tsx");
		expect(result.summary).toContain("Couldn't resolve rainbowindex/tailwind.css");
		expect(result.summary).not.toContain("don't resolve");
		const report = read(root, "migration-report.md");
		expect(report).toContain("`rainbowindex/tailwind.css` couldn't be resolved");
		expect(report).not.toContain("`text-sm`");
	});

	test("is made against the preset once it resolves", async () => {
		const root = project({
			"src/index.css": SHADCN,
			"src/App.tsx": APP,
			...TW_ANIMATE,
			...installedEngine({
				"index.css": "",
				"tailwind.css":
					"@text {\n\tsm: 0.875rem, 1.25rem;\n}\n@shadow {\n\tmd: 0 4px 6px rgb(0 0 0 / 0.1);\n}\n",
			}),
		});
		const result = await runMigrate(root, "src/**/*.tsx");
		expect(result.summary).toContain("All 3 classes in your source resolve.");
	});
});

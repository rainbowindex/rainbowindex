/**
 * Every committed file a script generates, against what the script generates
 * now.
 *
 * A generated file is committed so that nothing downstream has to run its
 * generator: not a build, not an install. The cost is that it can fall behind,
 * so every generator exports a pure `generate()` (`scripts/lib/generated.mjs`),
 * and this calls each one the registry lists (`scripts/generators.mjs`) and
 * compares what it returns with the disk. What it returns is held to its row's
 * `writes` by the framework itself, on every run (`generatedFiles`).
 *
 * The registry also says what each generator reads, and `pnpm gen` runs down
 * it, so its order has to be producers first. So this holds `reads` to the
 * generated modules the generator's code loads — the edge no file read shows,
 * because a module is cached by the first process that loads it — and the order
 * to both.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { GENERATORS } from "../scripts/generators.mjs";
import { generatedFiles, pathNames as names } from "../scripts/lib/generated.mjs";
import { parseModule } from "../scripts/lib/ts-module.mjs";
import { holdRule } from "./helpers/policy.js";
import { REPO_ROOT, readRepoFile, repoPath, runtimeImportsReachableFrom } from "./helpers/repo.js";

type Files = ReadonlyMap<string, string>;

/**
 * What each generator writes, by its script, held to its row as a run holds it:
 * run once, for every check here.
 */
const generated = new Map<string, Promise<Files>>();
function filesOf(script: string): Promise<Files> {
	let files = generated.get(script);
	if (files === undefined) {
		const row = GENERATORS.find((entry) => entry.script === script);
		if (row === undefined) throw new Error(`${script} is not in scripts/generators.mjs`);
		files = import(pathToFileURL(repoPath(script)).href)
			.then(({ generate }) => generate())
			.then((returned) => generatedFiles(row, returned));
		generated.set(script, files);
	}
	return files;
}

/** The files a generator returns, from the repository root. */
const writtenBy = async (script: string) =>
	[...(await filesOf(script)).keys()].map((path) => relative(REPO_ROOT, path));

function expectOnDisk(files: Files, command: string) {
	expect(files.size).toBeGreaterThan(0);
	for (const [path, body] of files) {
		const shown = relative(REPO_ROOT, path);
		expect(existsSync(path), `${shown} is missing: run \`${command}\``).toBe(true);
		expect(readFileSync(path, "utf8"), `${shown} is stale: run \`${command}\``).toBe(body);
	}
}

describe("every generated file is what its generator writes", () => {
	for (const { script, command } of GENERATORS) {
		it(script, async () => {
			expectOnDisk(await filesOf(script), command);
		});
	}
});

describe("the generator registry", () => {
	/** The root package's scripts. */
	const scripts = (): Record<string, string> => JSON.parse(readRepoFile("package.json")).scripts;

	it("lists every `generate` script of the repository", () => {
		const scripts = new Set(GENERATORS.map(({ script }) => script));
		const generators = readdirSync(repoPath("scripts"))
			.filter((name) => /^generate(?:-.+)?\.mjs$/.test(name))
			.map((name) => `scripts/${name}`);
		expect(generators.filter((script) => !scripts.has(script))).toEqual([]);
	});

	it("is what `pnpm gen` runs", () => {
		expect(scripts().gen).toBe("node scripts/generators.mjs");
	});

	it("has one writer for each generated file", async () => {
		const writers = new Map<string, string[]>();
		for (const { script } of GENERATORS) {
			for (const file of await writtenBy(script)) {
				writers.set(file, [...(writers.get(file) ?? []), script]);
			}
		}
		expect([...writers].filter(([, scripts]) => scripts.length > 1)).toEqual([]);
	});

	it("reads only paths that are there", () => {
		const missing = GENERATORS.flatMap(({ script, reads }) =>
			reads
				.filter((path) => !existsSync(repoPath(path.split("*")[0])))
				.map((path) => `${script} reads ${path}`),
		);
		expect(missing).toEqual([]);
	});

	it("names, in `reads`, every generated module a generator's code loads", async () => {
		// A generator that loads an engine module loads what that module imports,
		// generated modules included, and a module is cached by the first process
		// that loads it: the edge the list's order answers to has to be written down,
		// or a regenerated root list reaches the claim tables a run late. Type-only
		// imports are erased, so they load nothing.
		const outputs = new Set<string>();
		for (const { script } of GENERATORS)
			for (const file of await writtenBy(script)) outputs.add(file);
		const loaded = (script: string) => [...runtimeImportsReachableFrom(script)];
		const hits = (
			await Promise.all(
				GENERATORS.map(async ({ script, reads }) => {
					const own = await writtenBy(script);
					return loaded(script)
						.filter((file) => outputs.has(file) && !own.includes(file))
						.filter((file) => !reads.some((path) => names(path, file)))
						.map((file) => ({ where: `${script} → ${file}` }));
				}),
			)
		).flat();
		holdRule(
			hits,
			{
				allowed: [
					{
						where: "scripts/generate-preset.mjs → src/cascade/slot-readers.generated.ts",
						why: "loads the cascade's group table through the engine; the slot readers are read under the preset it writes, and a slot's group orders rules, never what the preset holds",
					},
				],
			},
			"add the module to the generator's `reads` in scripts/generators.mjs",
		);
	});

	it("runs a generator after every generator that writes what it reads", () => {
		const late = GENERATORS.flatMap((consumer, at) =>
			GENERATORS.slice(at + 1)
				.filter((producer) =>
					producer.writes.some((path) =>
						consumer.reads.some((read) => names(read, path) || names(path, read)),
					),
				)
				.map((producer) => `${consumer.script} runs before ${producer.script}`),
		);
		expect(late).toEqual([]);
	});

	it("leaves the formatter only the files a person edits", async () => {
		// A file a generator writes whole is held to it here, so its generator prints
		// it plainly and `biome.json` excludes it, or the two would each undo the
		// other. A file it patches is a person's, and stays under the formatter.
		const biome = JSON.parse(readRepoFile("biome.json"));
		const excluded = (biome.files.includes as string[])
			.filter((pattern) => pattern.startsWith("!"))
			.map((pattern) => pattern.slice(1));
		const wrong: string[] = [];
		for (const { script, patches = [] } of GENERATORS) {
			const files = await writtenBy(script);
			for (const path of patches) {
				if (!files.some((file) => names(path, file))) wrong.push(`${script} patches no ${path}`);
			}
			for (const file of files) {
				const patched = patches.some((path) => names(path, file));
				if (excluded.some((path) => names(path, file)) === patched) {
					wrong.push(
						`${file}: ${patched ? "patched, and excluded" : "written whole, and formatted"}`,
					);
				}
			}
		}
		expect(wrong).toEqual([]);
	});
});

describe("a generated module of the engine", () => {
	/** A value with no code in it: literals, and arrays, objects and `as const` of them. */
	const isData = (node: ts.Node): boolean => {
		if (ts.isAsExpression(node)) return isData(node.expression);
		if (ts.isArrayLiteralExpression(node)) return node.elements.every(isData);
		if (ts.isObjectLiteralExpression(node)) {
			return node.properties.every((p) => ts.isPropertyAssignment(p) && isData(p.initializer));
		}
		if (ts.isPrefixUnaryExpression(node)) return ts.isNumericLiteral(node.operand);
		return (
			ts.isStringLiteral(node) ||
			ts.isNoSubstitutionTemplateLiteral(node) ||
			ts.isNumericLiteral(node) ||
			node.kind === ts.SyntaxKind.TrueKeyword ||
			node.kind === ts.SyntaxKind.FalseKeyword
		);
	};
	/** A statement a data module may hold: a type, a type import, or an exported literal. */
	const isDataStatement = (statement: ts.Statement): boolean =>
		ts.isTypeAliasDeclaration(statement) ||
		(ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly === true) ||
		(ts.isVariableStatement(statement) &&
			(statement.declarationList.flags & ts.NodeFlags.Const) !== 0 &&
			statement.declarationList.declarations.every(
				(declaration) => declaration.initializer !== undefined && isData(declaration.initializer),
			));

	it("exports data, and the engine decodes it", async () => {
		// A decoder written out as strings inside a generator ships to the
		// browser unreviewed by tsc and Biome until a regeneration, and twice
		// when two generators need it. The decoder lives in source, beside what
		// reads it (merge/claim-tables.ts, migrate/preset-scales.ts,
		// vocabulary/roots.ts), and a generated module is what it decodes.
		const code: string[] = [];
		for (const { script } of GENERATORS.filter(({ script }) => script.startsWith("scripts/"))) {
			for (const [path, body] of await filesOf(script)) {
				if (!path.endsWith(".ts")) continue;
				const file = parseModule(body, path);
				for (const statement of file.statements.filter((s) => !isDataStatement(s))) {
					code.push(`${relative(REPO_ROOT, path)}: ${statement.getText(file).split("\n")[0]}`);
				}
			}
		}
		expect(code).toEqual([]);
	});
});

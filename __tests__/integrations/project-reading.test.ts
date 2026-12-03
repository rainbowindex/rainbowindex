/**
 * One project, read the same way by every integration: the entry it settles
 * on, what the lookup found that it says, and whether the theme it hands on is
 * the entry's.
 *
 * Each integration once read the project its own way — the PostCSS plugin per
 * pass, the Vite plugin through a project it held, the unplugin adapter through
 * `clientTheme(root)`, the lint rules through `openProject` — and each was
 * checked one example at a time. They read through one contract now
 * (`ProjectReading`, project/project.ts), and this asks all four about every
 * shape of project the lookup tells apart: each has to give that shape's
 * answer.
 *
 * What each one reads back is what reaches its user:
 * - **PostCSS**: every stylesheet of the shape on a pass of its own, as a
 *   bundler hands them over. The entry is the pass that compiled the scanned
 *   markup, and the findings are the warnings the passes gave.
 * - **Vite**: the same passes through the PostCSS plugin the Vite plugin
 *   injects, and the snapshot module it serves — which has to name the same
 *   entry first among the files it rests on, and hold the same theme.
 * - **unplugin**: the snapshot module, and the files it rests on. It says
 *   nothing of what the lookup found: the PostCSS plugin the app runs beside it
 *   does.
 * - **lint**: the rules' session — its entry, its diagnostics, its theme.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import postcss, { type AcceptedPlugin } from "postcss";
import { beforeEach, describe, expect, it } from "vitest";
import { warningCode } from "../../src/diagnostics.js";
import { getProjectTheme } from "../../src/integrations/lint/theme.js";
import { forgetProjects, nodeReading } from "../../src/project/project.js";
import rainbowindex from "../../src/integrations/postcss/index.js";
import { SNAPSHOT_IDS } from "../../src/integrations/snapshot-module.js";
import { captureConsole } from "../helpers/console.js";
import { codesOf } from "../helpers/diagnostics.js";
import { ACTIVATE, read, testProject } from "../helpers/test-project.js";
import { fakeServer, injectedPostcss, vitePlugin } from "../helpers/vite.js";
import { PROBE, PROBE_RULE, publishesProbe, unpluginSnapshot } from "./integration-readers.js";

/** The colour only the entry declares, and the markup that uses it. */
const PROBE_THEME = `@color {\n\t${PROBE}: 0.18 30;\n}\n`;
const MARKUP = { "src/App.tsx": `<div className="bg-${PROBE}-500" />\n` };

/** What the lookup finds besides the entry, and where a project stops: the codes this table compares. */
const LOOKUP_CODES = new Set(["RI-1404", "RI-1605", "RI-1613", "RI-1619", "RI-1620"]);

/** What an integration made of a project. */
type Answer =
	| {
			/** The entry, relative to the project, or `null` for none. */
			readonly entry: string | null;
			/** The codes of what the lookup found that it says, sorted. */
			readonly findings: readonly string[];
			/** Whether the theme it compiles with or publishes holds the entry's colour. */
			readonly probe: boolean;
	  }
	/** It stopped, with this code. */
	| { readonly stop: string };

interface Shape {
	readonly name: string;
	readonly files: Readonly<Record<string, string>>;
	/** Folders made on a candidate path, which the lookup cannot read (RI-1404). */
	readonly folders?: readonly string[];
	/** The stylesheets a bundler hands the PostCSS plugin, each on a pass of its own. */
	readonly stylesheets: readonly string[];
	/** What every integration answers, and the unplugin adapter, which says no finding, too. */
	readonly answer: Answer;
}

const SHAPES: readonly Shape[] = [
	{
		name: "an entry on a candidate path",
		files: { "src/index.css": `${ACTIVATE}${PROBE_THEME}` },
		stylesheets: ["src/index.css"],
		answer: { entry: "src/index.css", findings: [], probe: true },
	},
	{
		name: "an entry whose theme is behind a relative `@import`",
		files: {
			"src/index.css": `${ACTIVATE}@import "./tokens.css";\n`,
			"src/tokens.css": PROBE_THEME,
		},
		stylesheets: ["src/index.css", "src/tokens.css"],
		answer: { entry: "src/index.css", findings: [], probe: true },
	},
	{
		name: "an entry `rainbowindex.json` names off the candidate paths, beside a second theme",
		files: {
			"rainbowindex.json": '{ "css": "theme/main.css" }\n',
			"theme/main.css": `${ACTIVATE}${PROBE_THEME}`,
			"src/admin/admin.css": `${ACTIVATE}@color {\n\tadmin: 0.2 30;\n}\n`,
		},
		stylesheets: ["theme/main.css", "src/admin/admin.css"],
		answer: { entry: "theme/main.css", findings: ["RI-1619"], probe: true },
	},
	{
		name: "a candidate the walk passes over, and one it cannot read",
		files: {
			"src/index.css": '@import "@/styles/tokens.css";\nh1 {\n\tfont-size: 2rem;\n}\n',
			"src/styles/tokens.css": PROBE_THEME,
		},
		folders: ["src/style.css"],
		stylesheets: ["src/index.css", "src/styles/tokens.css"],
		answer: { entry: "src/styles/tokens.css", findings: ["RI-1404", "RI-1620"], probe: true },
	},
	{
		name: "no entry at all",
		files: { "src/plain.css": ".plain {\n\tcolor: red;\n}\n" },
		stylesheets: ["src/plain.css"],
		answer: { entry: null, findings: [], probe: false },
	},
	{
		name: "a `rainbowindex.json` that cannot be used",
		files: {
			"rainbowindex.json": '{ "css": 42 }\n',
			"src/index.css": `${ACTIVATE}${PROBE_THEME}`,
		},
		stylesheets: ["src/index.css"],
		answer: { stop: "RI-1613" },
	},
];

/** The code a failure carries, read off its message. */
function stopOf(error: unknown): string {
	return warningCode(error instanceof Error ? error.message : String(error)) ?? String(error);
}

/** `answer` with what the unplugin adapter has no channel for left out. */
function silent(answer: Answer): Answer {
	return "stop" in answer ? answer : { ...answer, findings: [] };
}

/**
 * The passes of `shape`'s stylesheets through `plugins`: the entry is the one
 * that compiled the markup's class, and the findings are what every pass said
 * from the lookup. `transform` is what runs on a stylesheet before PostCSS does.
 */
async function passes(
	root: string,
	shape: Shape,
	plugins: AcceptedPlugin[],
	transform: (code: string, file: string) => Promise<string> = async (code) => code,
): Promise<Answer> {
	let entry: string | null = null;
	const findings: string[] = [];
	for (const stylesheet of shape.stylesheets) {
		const file = join(root, stylesheet);
		const code = await transform(read(root, stylesheet), file);
		let result: postcss.Result;
		try {
			result = await postcss(plugins).process(code, { from: file });
		} catch (error) {
			return { stop: stopOf(error) };
		}
		if (result.css.includes(PROBE_RULE)) entry = stylesheet;
		findings.push(...codesOf(result.warnings()).filter((code) => LOOKUP_CODES.has(code)));
	}
	return { entry, findings: findings.sort(), probe: entry !== null };
}

/** The first stylesheet among `files` a snapshot rests on — its entry — relative to `root`. */
function entryOf(root: string, files: readonly string[]): string | null {
	const entry = files.find((file) => file.endsWith(".css"));
	return entry === undefined ? null : entry.slice(root.length + 1);
}

/** Each integration's answer for the project at `root`, laid out as `shape`. */
const INTEGRATIONS: Readonly<Record<string, (root: string, shape: Shape) => Promise<Answer>>> = {
	PostCSS: (root, shape) => passes(root, shape, [rainbowindex({ cwd: root })]),

	Vite: async (root, shape) => {
		const server = fakeServer(root);
		const vite = vitePlugin();
		const patch = await vite.config({ root });
		await vite.configResolved(server.config);
		await vite.configureServer(server.server);
		const compiled = await passes(
			root,
			shape,
			injectedPostcss(patch),
			async (code, file) => (await vite.transform(code, file)) ?? code,
		);
		let published: string;
		try {
			published = (await vite.load(SNAPSHOT_IDS.vite.resolvedId)) ?? "";
		} catch (error) {
			const stop = stopOf(error);
			return "stop" in compiled && compiled.stop === stop ? compiled : { stop: `split: ${stop}` };
		}
		if ("stop" in compiled) return { stop: `split: ${compiled.stop}` };
		const entry = entryOf(root, vite.watched);
		const probe = publishesProbe(published);
		// The snapshot and the compile are one reading: two answers are a split.
		return {
			entry: entry === compiled.entry ? entry : `split: ${entry} / ${compiled.entry}`,
			findings: compiled.findings,
			probe: probe === compiled.probe && probe,
		};
	},

	unplugin: async (root) => {
		try {
			const { code, watched } = await unpluginSnapshot(root);
			return { entry: entryOf(root, watched), findings: [], probe: publishesProbe(code) };
		} catch (error) {
			return { stop: stopOf(error) };
		}
	},

	lint: async (root) => {
		const session = getProjectTheme({ cwd: root });
		const { lookup } = nodeReading(root).project();
		if (lookup.kind === "stopped") return { stop: lookup.problem.code ?? "no reason" };
		if (session === null) return { entry: null, findings: [], probe: false };
		return {
			entry: lookup.entry?.path.slice(root.length + 1) ?? null,
			findings: codesOf(session.diagnostics)
				.filter((code) => LOOKUP_CODES.has(code))
				.sort(),
			probe: PROBE in session.theme.colors,
		};
	},
};

// The development console says what a pass could not read; this table reads
// what each integration hands its own user instead.
captureConsole();

beforeEach(() => {
	forgetProjects();
});

describe("every integration reads a project the one way", () => {
	for (const shape of SHAPES) {
		it.each(Object.keys(INTEGRATIONS))(`${shape.name}: %s`, async (integration) => {
			const root = testProject({ ...MARKUP, ...shape.files }, { perTest: true });
			for (const folder of shape.folders ?? []) mkdirSync(join(root, folder), { recursive: true });
			const answer = await INTEGRATIONS[integration](root, shape);
			expect(answer).toEqual(integration === "unplugin" ? silent(shape.answer) : shape.answer);
		});
	}
});

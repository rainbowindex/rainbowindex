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
 * - **Vite**: two readings, each on its own row, so each has to give the
 *   shape's answer and the two cannot disagree. Its compile: the same passes
 *   through the PostCSS plugin the Vite plugin injects, each stylesheet through
 *   the plugin's `transform` first. Its snapshot: the module it serves, whose
 *   first file is the entry, and which says nothing of what the lookup found.
 * - **unplugin**: the snapshot module, and the files it rests on. It says
 *   nothing of what the lookup found: the PostCSS plugin the app runs beside it
 *   does.
 * - **lint**: the rules' session — its entry, its diagnostics, its theme.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect } from "vitest";
import { warningCode } from "../../src/editor/compat.js";
import { getProjectTheme } from "../../src/integrations/lint/theme.js";
import { forgetProjects, nodeReading } from "../../src/project/project.js";
import { captureConsole } from "../helpers/console.js";
import { codesOf } from "../helpers/diagnostics.js";
import { posixRelative } from "../helpers/paths.js";
import { type PostcssOutput, type PostcssSession, postcssSession } from "../helpers/postcss.js";
import { rows } from "../helpers/rows.js";
import { entry, read, testProject } from "../helpers/test-project.js";
import { fakeServer, startedPlugin, unpluginSnapshot } from "../helpers/vite.js";
import { compilesProbe, PROBE, PROBE_CLASS, publishesProbe } from "./integration-readers.js";

/** The colour only the entry declares, and the markup that uses it. */
const PROBE_THEME = `@color {\n\t${PROBE}: 0.18 30;\n}\n`;
const MARKUP = { "src/App.tsx": `<div className="${PROBE_CLASS}" />\n` };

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
	/** What every integration answers, as far as it has a channel for it. */
	readonly answer: Answer;
}

const SHAPES: readonly Shape[] = [
	{
		name: "an entry on a candidate path",
		files: { "src/index.css": entry(PROBE_THEME) },
		stylesheets: ["src/index.css"],
		answer: { entry: "src/index.css", findings: [], probe: true },
	},
	{
		name: "an entry whose theme is behind a relative `@import`",
		files: {
			"src/index.css": entry(`@import "./tokens.css";\n`),
			"src/tokens.css": PROBE_THEME,
		},
		stylesheets: ["src/index.css", "src/tokens.css"],
		answer: { entry: "src/index.css", findings: [], probe: true },
	},
	{
		name: "an entry `rainbowindex.json` names off the candidate paths, beside a second theme",
		files: {
			"rainbowindex.json": '{ "css": "theme/main.css" }\n',
			"theme/main.css": entry(PROBE_THEME),
			"src/admin/admin.css": entry(`@color {\n\tadmin: 0.2 30;\n}\n`),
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
			"src/index.css": entry(PROBE_THEME),
		},
		stylesheets: ["src/index.css"],
		answer: { stop: "RI-1613" },
	},
];

/** The code a failure carries, read off its message. */
function stopOf(error: unknown): string {
	return warningCode(error instanceof Error ? error.message : String(error)) ?? String(error);
}

/** `answer` with what a snapshot module has no channel for left out: what the lookup found. */
function silent(answer: Answer): Answer {
	return "stop" in answer ? answer : { ...answer, findings: [] };
}

/**
 * The passes of `shape`'s stylesheets through `run`: the entry is the one that
 * compiled the markup's class, and the findings are what every pass said from
 * the lookup. `transform` is what runs on a stylesheet before PostCSS does.
 */
async function passes(
	root: string,
	shape: Shape,
	run: PostcssSession,
	transform: (code: string, file: string) => Promise<string> = async (code) => code,
): Promise<Answer> {
	let entry: string | null = null;
	const findings: string[] = [];
	for (const stylesheet of shape.stylesheets) {
		const file = join(root, stylesheet);
		const code = await transform(read(root, stylesheet), file);
		let output: PostcssOutput;
		try {
			output = await run(code, file);
		} catch (error) {
			return { stop: stopOf(error) };
		}
		if (compilesProbe(output.css)) entry = stylesheet;
		findings.push(...output.codes.filter((code) => LOOKUP_CODES.has(code)));
	}
	return { entry, findings: findings.sort(), probe: entry !== null };
}

/**
 * What a snapshot module `load` serves says of the project at `root`: its
 * entry, the first stylesheet among the files it rests on, and whether the
 * theme it publishes holds the entry's colour.
 */
async function snapshotSays(
	root: string,
	load: () => Promise<{ readonly code: string; readonly watched: readonly string[] }>,
): Promise<Answer> {
	try {
		const { code, watched } = await load();
		const entry = watched.find((file) => file.endsWith(".css"));
		return {
			entry: entry === undefined ? null : posixRelative(root, entry),
			findings: [],
			probe: publishesProbe(code),
		};
	} catch (error) {
		return { stop: stopOf(error) };
	}
}

/** One integration's reading of a project, and the part of a shape's answer it has a channel for. */
interface Integration {
	readonly read: (root: string, shape: Shape) => Promise<Answer>;
	/** The answer it gives for a shape's: the whole of it, unless it says less. */
	readonly gives?: (answer: Answer) => Answer;
}

/** Each integration's reading of the project at `root`, laid out as `shape`. */
const INTEGRATIONS: Readonly<Record<string, Integration>> = {
	PostCSS: { read: (root, shape) => passes(root, shape, postcssSession({ cwd: root })) },

	"Vite compile": {
		read: async (root, shape) => {
			const vite = await startedPlugin(fakeServer(root));
			return passes(
				root,
				shape,
				postcssSession(vite.postcss),
				async (code, file) => (await vite.transform(code, file)) ?? code,
			);
		},
	},

	"Vite snapshot": {
		read: async (root) => {
			const vite = await startedPlugin(fakeServer(root));
			return snapshotSays(root, async () => ({
				code: await vite.snapshot(),
				watched: vite.watched,
			}));
		},
		gives: silent,
	},

	unplugin: { read: (root) => snapshotSays(root, () => unpluginSnapshot(root)), gives: silent },

	lint: {
		read: async (root) => {
			const session = getProjectTheme({ cwd: root });
			const { lookup } = nodeReading(root).project();
			if (lookup.kind === "stopped") return { stop: lookup.problem.code ?? "no reason" };
			if (session === null) return { entry: null, findings: [], probe: false };
			return {
				entry: lookup.entry === null ? null : posixRelative(root, lookup.entry.path),
				findings: codesOf(session.diagnostics)
					.filter((code) => LOOKUP_CODES.has(code))
					.sort(),
				probe: PROBE in session.theme.colors,
			};
		},
	},
};

// The development console says what a pass could not read; this table reads
// what each integration hands its own user instead.
captureConsole();

beforeEach(() => {
	forgetProjects();
});

describe.each(SHAPES)("every integration reads $name the one way", (shape) => {
	rows(INTEGRATIONS, async (_integration, { read, gives = (answer: Answer) => answer }) => {
		const root = testProject({ ...MARKUP, ...shape.files }, { perTest: true });
		for (const folder of shape.folders ?? []) mkdirSync(join(root, folder), { recursive: true });
		expect(await read(root, shape)).toEqual(gives(shape.answer));
	});
});

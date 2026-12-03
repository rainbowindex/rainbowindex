// @ts-check

/**
 * Every example checks what it built.
 *
 * A build that exits 0 proves little here. A scan glob that misses a
 * framework's source directory compiles a valid stylesheet with none of the
 * app's classes in it, and nothing warns; a preset whose `@import` went
 * unresolved leaves its tokens undefined, just as quietly. So each app below
 * names the classes its emitted CSS must hold, in groups that each say which
 * path put them there — the markup a scan of the framework's source directory
 * finds, and the places only that framework's reading reaches: Astro
 * frontmatter, a Svelte `<script>` or `class:` directive, a `recipe()` config,
 * a client component. A missing class fails the run and names its group, so a
 * failure says what broke.
 *
 * The other half an example can lose quietly is the theme its client code
 * merges against. `ri()` in a browser bundle knows the project's sizes and
 * colors only from the snapshot the Vite plugin, or the generated module,
 * publishes there; without it `ri()` guesses, and a guess can drop a class.
 * So an app whose client code calls `ri()` also names the merges it shows, and
 * each is run against the snapshot read out of its client JavaScript. No
 * snapshot in the bundle, or one that resolves a merge differently, fails the
 * run and names the merge.
 *
 * The groups are samples, chosen to say which path put a class there. Beside
 * them, every class an app's sources write is checked to compile against its
 * stylesheet, as the editor and the `no-unknown-class` lint rule read it
 * (`EditorSession.classProblems`): a class added to an example and declared
 * nowhere fails the run without anyone adding it to a group.
 *
 *   node examples/verify.mjs [example…]   # after `pnpm examples:build`; no name checks every app
 *
 * Every folder in `examples/` is either an app here or a library in `LIBRARIES`,
 * and a folder that is neither fails the run: a new example is checked from the
 * day it lands, or says why not.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { createNodeImportResolver, createRi, hydrateSnapshot, SNAPSHOT_FORMAT } from "rainbowindex";
import { createEditorSession } from "rainbowindex/editor";
import { globSync } from "tinyglobby";
import { hasRuleFor } from "../scripts/lib/class-rule.mjs";

const EXAMPLES = fileURLToPath(new URL(".", import.meta.url));

/**
 * A merge an example shows: the arguments its `ri()` call is given in the state
 * that exercises it, and what they have to come to. Each argument is a string
 * literal of the app's source, so the client JavaScript has to carry it as
 * written: an edit to the call that is not made here fails the run.
 *
 * @typedef {{ args: string[]; result: string }} Merge
 */

/**
 * What one app's build has to hold: where it writes CSS (globs from the app's
 * folder) and the classes that CSS must have a rule for, by the path that put
 * them there; and for an app whose client code calls `ri()`, where its client
 * JavaScript is and the merges it shows.
 *
 * `entry` is the app's stylesheet and `sources` the files that write its
 * classes, globs from the app's folder: every class they write has to compile.
 *
 * @typedef {object} App
 * @property {string[]} css
 * @property {string} entry
 * @property {string[]} sources
 * @property {Record<string, string[]>} expect
 * @property {{ js: string[]; merges: Record<string, Merge> }} [client]
 */

/** @type {Record<string, App>} */
const APPS = {
	astro: {
		// Astro inlines a stylesheet under 4 kB into the page, so the page counts too.
		css: ["dist/**/*.css", "dist/**/*.html"],
		entry: "src/styles.css",
		sources: ["src/**/*.astro"],
		expect: {
			"the markup of src/pages/index.astro": ["text-brand-700", "bg-brand-500"],
			"its frontmatter, which nothing but the scanner's .astro reader sees": [
				"rounded-xl",
				"shadow-md",
			],
		},
	},
	"design-system-consumer": {
		css: ["dist/app.css"],
		entry: "src/index.css",
		sources: ["src/**/*.js", "../design-system-package/lib/**/*.js"],
		expect: {
			// Both are written by hand in the consumer's own source, so the scanner
			// finds them whether or not the package's lib is scanned: they compile
			// only if the package's directives were read.
			'@import "…/rainbow.css" — the package\'s directives were read': [
				"rounded-control",
				"text-accent-700",
			],
			// These exist only inside node_modules/@…/design-system/lib.
			"rainbowindex.safelistSources — the package's own classes were scanned": [
				"bg-accent-500",
				"bg-surface",
				"ds-focus-ring",
			],
			// The package's components write them, and its rainbow.css declares them.
			"the tokens the package ships for its own components": ["font-medium", "shadow-md"],
			"the consumer's own theme, alongside the package's": [
				"text-brand-700",
				"min-h-screen",
				"text-2xl",
				"font-bold",
			],
		},
	},
	nextjs: {
		// `static/css` under webpack, `static/chunks` under Turbopack.
		css: [".next/static/**/*.css"],
		entry: "app/styles.css",
		sources: ["app/**/*.tsx"],
		expect: {
			"app/, which only the @source in app/styles.css points the scan at": [
				"text-brand-700",
				"place-items-center",
			],
			"the ri() call in the client component app/Toggle.tsx": ["bg-brand-700"],
		},
		client: {
			js: [".next/static/**/*.js"],
			merges: {
				"app/Toggle.tsx, emphasised: the bound ri() from the generated snapshot": {
					args: ["rounded-lg px-4 py-2 font-medium bg-brand-500 text-white", "bg-brand-700"],
					result: "rounded-lg px-4 py-2 font-medium text-white bg-brand-700",
				},
			},
		},
	},
	"react-router": {
		css: ["dist/assets/*.css"],
		entry: "src/styles.css",
		sources: ["src/**/*.tsx"],
		expect: {
			"the route markup in src/routes/": ["text-brand-700", "max-w-prose"],
			"the ri() call that styles the active link in src/routes/Layout.tsx": ["bg-brand-500"],
		},
		client: {
			js: ["dist/assets/*.js"],
			merges: {
				"src/routes/Layout.tsx, the active link: text-white replaces text-gray-600": {
					args: ["rounded-lg px-3 py-1.5 font-medium text-gray-600", "bg-brand-500 text-white"],
					result: "rounded-lg px-3 py-1.5 font-medium bg-brand-500 text-white",
				},
			},
		},
	},
	sveltekit: {
		css: [".svelte-kit/output/client/**/*.css"],
		entry: "src/styles.css",
		sources: ["src/**/*.svelte"],
		expect: {
			"the markup of src/routes/+page.svelte": ["text-brand-700", "place-items-center"],
			"the $derived ri() call in its <script>": ["bg-brand-700"],
			"the class: directive on its button": ["shadow-md"],
		},
		client: {
			js: [".svelte-kit/output/client/**/*.js"],
			merges: {
				"src/routes/+page.svelte, emphasised: the $derived ri() call": {
					args: ["rounded-lg px-4 py-2 font-medium bg-brand-500 text-white", "bg-brand-700"],
					result: "rounded-lg px-4 py-2 font-medium text-white bg-brand-700",
				},
			},
		},
	},
	"vite-react": {
		css: ["dist/assets/*.css"],
		entry: "src/styles.css",
		sources: ["src/**/*.tsx"],
		expect: {
			"the markup of src/App.tsx": ["text-brand-700", "bg-brand-900"],
			"the recipe() config, read as source like a cva/tv one": ["shadow-sm", "px-3"],
		},
		client: {
			js: ["dist/assets/*.js"],
			// `recipe()` merges its parts through the module-level `ri()`: base, then
			// each variant group, then the compound variant, then `class`.
			merges: {
				// Only the theme says `text-sm` is a size and `text-brand-700` a color.
				"src/App.tsx, Quiet, small: text-sm stays beside text-brand-700": {
					args: ["rounded-lg font-medium", "bg-brand-100 text-brand-700", "px-3 py-1 text-sm"],
					result: "rounded-lg font-medium bg-brand-100 text-brand-700 px-3 py-1 text-sm",
				},
				"src/App.tsx, Overridden: class beats the recipe's own bg-brand-500": {
					args: [
						"rounded-lg font-medium",
						"bg-brand-500 text-white",
						"px-4 py-2",
						"shadow-sm",
						"bg-brand-700",
					],
					result: "rounded-lg font-medium text-white px-4 py-2 shadow-sm bg-brand-700",
				},
			},
		},
	},
};

/**
 * Example folders that are not apps, each with the app that checks it. A
 * library has no stylesheet of its own; what it ships is proved by an app that
 * installs it.
 *
 * @type {Readonly<Record<string, string>>}
 */
const LIBRARIES = Object.freeze({ "design-system-package": "design-system-consumer" });

/**
 * The start of a published snapshot in a bundle: an object whose first key is
 * `format`, which `serializeSnapshot` writes first and says so. A minifier may
 * unquote a key or requote it, so either spelling is matched.
 */
const SNAPSHOT_START = /\{\s*(["'`]?)format\1\s*:\s*\d+\s*,/g;

/** A key every snapshot has, to tell one from another object that starts with a `format`. */
const SNAPSHOT_KEY = /[{,]\s*(["'`]?)customStaticProps\1\s*:/;

/**
 * The index of the brace that closes the one at `start`, reading strings as
 * strings, or -1.
 *
 * @param {string} text
 * @param {number} start
 */
function closingBrace(text, start) {
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === "`") {
			for (i++; i < text.length && text[i] !== char; i++) if (text[i] === "\\") i++;
		} else if (char === "{") depth++;
		else if (char === "}" && --depth === 0) return i;
	}
	return -1;
}

/**
 * Every theme snapshot a client file publishes, as the data it embeds.
 *
 * The literal is evaluated rather than parsed as JSON: a minifier rewrites it as
 * JavaScript (unquoted keys, template strings, a long string array as one
 * `split`), and it is still plain data, with nothing in scope to call. A literal
 * that is not, one that names a variable, throws here and fails the app.
 *
 * @param {string} js
 * @returns {unknown[]}
 */
function publishedSnapshots(js) {
	return [...js.matchAll(SNAPSHOT_START)].flatMap((match) => {
		const end = closingBrace(js, match.index);
		if (end === -1) return [];
		const literal = js.slice(match.index, end + 1);
		if (!SNAPSHOT_KEY.test(literal)) return [];
		return [runInNewContext(`(${literal})`, {}, { timeout: 1000 })];
	});
}

/**
 * What is wrong with an app's client JavaScript, as lines: a merge argument the
 * code no longer carries, no snapshot published, a snapshot of a format this
 * release ignores, or a merge that a published snapshot resolves differently.
 *
 * @param {string} dir
 * @param {NonNullable<App["client"]>} client
 * @returns {string[]}
 */
function clientFailures(dir, { js: globs, merges }) {
	const files = globSync(globs, { cwd: dir, absolute: true });
	const sources = files.map((file) => ({ file, js: readFileSync(file, "utf8") }));
	const all = sources.map(({ js }) => js).join("\n");
	const failed = Object.entries(merges).flatMap(([name, { args }]) => {
		const absent = args.filter((arg) => !all.includes(arg));
		return absent.length > 0
			? [`  ${name}: the client code no longer has ${absent.map((a) => `"${a}"`).join(", ")}`]
			: [];
	});
	const published = sources.flatMap(({ file, js }) =>
		publishedSnapshots(js).map((snapshot) => ({ file: relative(dir, file), snapshot })),
	);
	if (published.length === 0) {
		return [
			...failed,
			`  no theme snapshot in ${globs.join(" or ")}, so its ri() has no theme to merge against`,
		];
	}
	for (const { file, snapshot } of published) {
		const data = /** @type {import("rainbowindex").SerializedSnapshot} */ (snapshot);
		// A snapshot of another format hydrates to no theme at all (RI-2014): a
		// bundle that publishes one publishes nothing.
		if (data.format !== SNAPSHOT_FORMAT) {
			failed.push(
				`  ${file} publishes a format ${data.format} snapshot, which this release ignores`,
			);
			continue;
		}
		const hydrated = hydrateSnapshot(data);
		const ri = createRi(hydrated);
		for (const [name, { args, result }] of Object.entries(merges)) {
			const merged = ri(...args);
			if (merged !== result)
				failed.push(`  ${name}: ${file} merges to "${merged}", not "${result}"`);
		}
	}
	return failed;
}

/**
 * Every class `sources` write that compiles to nothing against the stylesheet
 * at `entry`, as a failure line each: what the editor and the lint rule say of
 * it. Read from the sources, so it needs no build.
 *
 * @param {string} dir
 * @param {Pick<App, "entry" | "sources">} app
 * @returns {string[]}
 */
function classFailures(dir, { entry, sources }) {
	const cssPath = join(dir, entry);
	const session = createEditorSession({
		css: readFileSync(cssPath, "utf8"),
		cssPath,
		resolveImport: createNodeImportResolver({ cwd: dir }),
	});
	return globSync(sources, { cwd: dir, absolute: true }).flatMap((path) =>
		session
			.classProblems(readFileSync(path, "utf8"), path)
			.map(({ message }) => `  ${relative(dir, path)}: ${message}`),
	);
}

/** The example folders: each directory here with a `package.json`. */
const folders = readdirSync(EXAMPLES, { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && existsSync(join(EXAMPLES, entry.name, "package.json")))
	.map((entry) => entry.name);
const unlisted = folders.filter((name) => !(name in APPS) && !(name in LIBRARIES));
const gone = [...Object.keys(APPS), ...Object.keys(LIBRARIES)].filter(
	(name) => !folders.includes(name),
);
if (unlisted.length > 0 || gone.length > 0) {
	for (const name of unlisted) {
		console.error(`examples: ${name}/ is neither an app in verify.mjs nor one of its LIBRARIES`);
	}
	for (const name of gone) console.error(`examples: verify.mjs lists ${name}, which has no folder`);
	process.exit(1);
}

const names = process.argv.slice(2);
if (names.includes("--help") || names.includes("-h")) {
	console.log("usage: node examples/verify.mjs [example…]   # after `pnpm examples:build`");
	console.log(`apps: ${Object.keys(APPS).join(", ")}`);
	for (const [library, app] of Object.entries(LIBRARIES))
		console.log(`${library}: checked by ${app}`);
	process.exit(0);
}
const unknown = names.filter((name) => !(name in APPS));
if (unknown.length > 0) {
	console.error(`examples: no app named ${unknown.join(", ")} — one of ${Object.keys(APPS)}`);
	process.exit(1);
}

let passed = true;
for (const name of names.length > 0 ? names : Object.keys(APPS)) {
	const app = APPS[name];
	const { css: globs, expect, client } = app;
	const dir = join(EXAMPLES, name);
	const noRule = classFailures(dir, app);
	if (noRule.length > 0) {
		console.error(`${name}: classes that compile to nothing\n${noRule.join("\n")}`);
		passed = false;
	}
	const files = globSync(globs, { cwd: dir, absolute: true });
	if (files.length === 0) {
		console.error(`${name}: no stylesheet at ${globs.join(" or ")} — was it built?`);
		passed = false;
		continue;
	}
	const css = files.map((file) => readFileSync(file, "utf8")).join("\n");
	const failed = Object.entries(expect).flatMap(([group, classes]) => {
		const missing = classes.filter((className) => !hasRuleFor(css, className));
		return missing.length > 0 ? [`  ${group}: missing ${missing.join(", ")}`] : [];
	});
	if (client !== undefined) failed.push(...clientFailures(dir, client));
	if (failed.length > 0) {
		console.error(`${name}: FAILED\n${failed.join("\n")}`);
		passed = false;
	} else {
		const total = Object.values(expect).flat().length;
		const count = client === undefined ? 0 : Object.keys(client.merges).length;
		const merges = count === 0 ? "" : `, and its ${count === 1 ? "merge" : `${count} merges`}`;
		console.log(`${name}: all ${total} classes compiled${merges}.`);
	}
}
process.exitCode = passed ? 0 : 1;

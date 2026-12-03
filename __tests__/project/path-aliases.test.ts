/**
 * Import aliases, read where a project declares them — tsconfig/jsconfig
 * `paths`, `aliases` in rainbowindex.json, and the aliases given in code
 * (src/project/path-aliases.ts).
 *
 * The reader is IO-free, so all of this runs it over an in-memory tree: every
 * rule TypeScript applies to a config is asserted without a disk. The Node
 * resolver reading through it, and the configs the frameworks' templates
 * write, are resolve-import.test.ts's.
 */

import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { type AliasFileReads, createPathAliases } from "../../src/project/path-aliases.js";
import { memoryTree } from "../helpers/memory-tree.js";

/** What `specifier`, written in a stylesheet in `fromDir`, maps to in the project at `/p`. */
function mapped(
	reads: AliasFileReads,
	specifier: string,
	fromDir = "/p/src",
	root: string | null = "/p",
): readonly string[] {
	return createPathAliases(reads).lookup(specifier, fromDir, { root }).files;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);

/** The paths `reads` lists more than once. */
const readTwice = (reads: readonly string[]): string[] =>
	reads.filter((path, i) => reads.indexOf(path) !== i);

/** The `paths` a chain's last config holds: `@/*` to `./src/*`. */
const SRC_PATHS = json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } });

/**
 * A chain of `length` configs, the one at `at(i)` extending the next
 * (`fanOut` times over), and the last holding {@link SRC_PATHS}.
 */
function extendsChain(
	length: number,
	at: (i: number) => string,
	fanOut = 1,
): Record<string, string> {
	return Object.fromEntries(
		Array.from({ length }, (_, i): [string, string] => {
			if (i === length - 1) return [at(i), SRC_PATHS];
			const next = posix.relative(posix.dirname(at(i)), at(i + 1));
			const spec = next.startsWith("..") ? next : `./${next}`;
			return [at(i), json({ extends: fanOut === 1 ? spec : Array(fanOut).fill(spec) })];
		}),
	);
}

/** One config per name under `/p`, each written by `config` from its name and every config's path. */
function everyConfig(
	names: readonly string[],
	config: (name: string, all: readonly string[]) => unknown,
): Record<string, string> {
	const all = names.map((name) => `./${name}.json`);
	return Object.fromEntries(
		names.map((name): [string, string] => [`/p/${name}.json`, json(config(name, all))]),
	);
}

/** TypeScript's placeholder for the folder of the config a lookup started from. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: the literal placeholder a config writes.
const CONFIG_DIR = "${configDir}";

describe("tsconfig paths, read the way TypeScript reads them", () => {
	it("reads targets from the file that declares `paths` when there is no `baseUrl`", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		expect(mapped(reads, "@/styles/tokens.css")).toEqual(["/p/src/styles/tokens.css"]);
	});

	it("reads targets from `baseUrl`, which is relative to the file that declares it", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({
				compilerOptions: { baseUrl: "./src", paths: { "@/*": ["styles/*"] } },
			}),
			"/q/tsconfig.json": json({
				extends: "./config/base.json",
				compilerOptions: { paths: { "@/*": ["styles/*"] } },
			}),
			"/q/config/base.json": json({ compilerOptions: { baseUrl: "../src" } }),
		});
		// From `baseUrl`, not from the file that declares `paths`.
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/styles/x.css"]);
		// Inherited from config/, so `../src` is /q/src — not the folder above /q.
		expect(mapped(reads, "@/x.css", "/q/app", null)).toEqual(["/q/src/styles/x.css"]);
	});

	it("reads inherited `paths` from the file that declared them", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ extends: "./.svelte-kit/tsconfig.json" }),
			"/p/.svelte-kit/tsconfig.json": json({
				compilerOptions: { paths: { "$lib/*": ["../src/lib/*"] } },
			}),
		});
		expect(mapped(reads, "$lib/tokens.css")).toEqual(["/p/src/lib/tokens.css"]);
	});

	it("applies an `extends` array in order, and the file's own options over all of it", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ extends: ["./a.json", "./b.json"] }),
			"/p/a.json": json({ compilerOptions: { paths: { "@/*": ["./from-a/*"] } } }),
			"/p/b.json": json({ compilerOptions: { paths: { "@/*": ["./from-b/*"] } } }),
			"/p/own/tsconfig.json": json({
				extends: ["../a.json", "../b.json"],
				compilerOptions: { paths: { "@/*": ["./mine/*"] } },
			}),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/from-b/x.css"]);
		expect(mapped(reads, "@/x.css", "/p/own")).toEqual(["/p/own/mine/x.css"]);
	});

	it("adds `.json` to a relative `extends` that names no file as written", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ extends: "./base" }),
			"/p/base.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/x.css"]);
	});

	it("follows an `extends` that names a package, the way TypeScript looks one up", () => {
		const reads = memoryTree({
			// A subpath with its extension, the documented spelling for @tsconfig/*.
			"/p/tsconfig.json": json({ extends: "@acme/tsconfig/web.json" }),
			"/p/node_modules/@acme/tsconfig/package.json": json({ name: "@acme/tsconfig" }),
			"/p/node_modules/@acme/tsconfig/web.json": json({
				compilerOptions: { paths: { "@/*": [`${CONFIG_DIR}/src/*`] } },
			}),
			// The package itself: its `tsconfig` field, from a node_modules above.
			"/p/apps/a/tsconfig.json": json({ extends: "shared-config" }),
			"/p/node_modules/shared-config/package.json": json({ tsconfig: "./base.json" }),
			"/p/node_modules/shared-config/base.json": json({
				compilerOptions: { paths: { "@/*": [`${CONFIG_DIR}/lib/*`] } },
			}),
			// A subpath with none, `.json` added: `astro/tsconfigs/strict`.
			"/p/apps/b/tsconfig.json": json({ extends: "kit/tsconfigs/strict" }),
			"/p/node_modules/kit/package.json": json({ name: "kit" }),
			"/p/node_modules/kit/tsconfigs/strict.json": json({
				compilerOptions: { paths: { "~/*": [`${CONFIG_DIR}/app/*`] } },
			}),
			// Through the package's `exports`, which then decide alone.
			"/p/apps/c/tsconfig.json": json({ extends: "exported/dom" }),
			"/p/node_modules/exported/package.json": json({
				exports: { "./dom": { types: "./nope.d.ts", require: "./configs/dom.json" } },
			}),
			"/p/node_modules/exported/configs/dom.json": json({
				compilerOptions: { paths: { "#dom/*": [`${CONFIG_DIR}/dom/*`] } },
			}),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/x.css"]);
		// `${configDir}` is the folder of the config the lookup started from.
		expect(mapped(reads, "@/x.css", "/p/apps/a")).toEqual(["/p/apps/a/lib/x.css"]);
		expect(mapped(reads, "~/x.css", "/p/apps/b")).toEqual(["/p/apps/b/app/x.css"]);
		expect(mapped(reads, "#dom/x.css", "/p/apps/c")).toEqual(["/p/apps/c/dom/x.css"]);
	});

	it("reads `null` as a value that clears what a base set, as TypeScript does", () => {
		const reads = memoryTree({
			"/p/base.json": json({
				compilerOptions: { baseUrl: "./lib", paths: { "@/*": ["./src/*"] } },
			}),
			"/p/tsconfig.json": json({ extends: "./base.json", compilerOptions: { paths: null } }),
			"/q/tsconfig.json": json({ extends: "../p/base.json", compilerOptions: { baseUrl: null } }),
		});
		expect(mapped(reads, "@/t.css")).toEqual([]);
		// With `baseUrl` cleared, the targets resolve from the file declaring `paths`.
		expect(mapped(reads, "@/t.css", "/q/src", null)).toEqual(["/p/src/t.css"]);
	});

	it("merges a config once however many of its bases extend the same one", {
		timeout: 10_000,
	}, () => {
		// Fourteen levels, each extending the next three times over: merged along
		// every path, this is 3¹⁴ merges, where TypeScript, keeping each extended
		// config by its path, does fifteen. Every file is read once either way, so
		// the reads cannot tell the two apart and the time is what is bounded.
		// The config, then fourteen levels: `/p/tsconfig.json`, `/p/c0.json` … `/p/c13.json`.
		const reads = memoryTree(
			extendsChain(15, (i) => (i === 0 ? "/p/tsconfig.json" : `/p/c${i - 1}.json`), 3),
		);
		const started = performance.now();
		expect(mapped(reads, "@/t.css")).toEqual(["/p/src/t.css"]);
		expect(performance.now() - started, "milliseconds for one lookup").toBeLessThan(2000);
	});

	it("reads a config's `paths` whatever the BOM a Windows editor saved it with", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": `\uFEFF${json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } })}`,
		});
		expect(mapped(reads, "@/t.css")).toEqual(["/p/src/t.css"]);
	});

	it(`reads \`${CONFIG_DIR}\` in an inherited \`baseUrl\` as the folder the lookup started from`, () => {
		const reads = memoryTree({
			"/p/node_modules/cfg/tsconfig.json": json({
				compilerOptions: { baseUrl: `${CONFIG_DIR}/src`, paths: { "@/*": ["./*"] } },
			}),
			"/p/node_modules/cfg/package.json": json({ name: "cfg" }),
			"/p/apps/web/tsconfig.json": json({ extends: "cfg" }),
		});
		expect(mapped(reads, "@/t.css", "/p/apps/web", null)).toEqual(["/p/apps/web/src/t.css"]);
	});

	it("follows an `extends` written as an absolute path, or with backslashes", () => {
		const reads = memoryTree({
			"/cfg/base.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
			"/p/tsconfig.json": json({ extends: "/cfg/base.json" }),
			"/q/config/base.json": json({ compilerOptions: { paths: { "@/*": ["../src/*"] } } }),
			"/q/tsconfig.json": json({ extends: ".\\config\\base.json" }),
		});
		expect(mapped(reads, "@/t.css", "/p/src", null)).toEqual(["/cfg/src/t.css"]);
		expect(mapped(reads, "@/t.css", "/q/src", null)).toEqual(["/q/src/t.css"]);
	});

	it("takes the `exports` key with the longest prefix, as Node and TypeScript do", () => {
		const reads = memoryTree({
			"/p/node_modules/cfg/package.json": json({
				name: "cfg",
				exports: { "./*": "./wrong/*.json", "./configs/*": "./right/*.json" },
			}),
			"/p/node_modules/cfg/wrong/configs/next.json": json({
				compilerOptions: { paths: { "@/*": [`${CONFIG_DIR}/wrong/*`] } },
			}),
			"/p/node_modules/cfg/right/next.json": json({
				compilerOptions: { paths: { "@/*": [`${CONFIG_DIR}/src/*`] } },
			}),
			"/p/tsconfig.json": json({ extends: "cfg/configs/next" }),
		});
		expect(mapped(reads, "@/t.css")).toEqual(["/p/src/t.css"]);
	});

	it("reads nothing from an `extends` cycle twice, and still reads the rest of it", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ extends: "./a.json" }),
			"/p/a.json": json({
				extends: "./tsconfig.json",
				compilerOptions: { paths: { "@/*": ["./src/*"] } },
			}),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/x.css"]);
	});

	it("follows `extends` sixteen hops — the config and sixteen more files — and no further", () => {
		// A chain written by hand is never this long; a generated one could be
		// any length, and the cap is what bounds the work.
		const chain = (length: number) =>
			memoryTree(extendsChain(length, (i) => (i === 0 ? "/p/tsconfig.json" : `/p/c${i}.json`)));
		expect(mapped(chain(17), "@/x.css")).toEqual(["/p/src/x.css"]);
		expect(mapped(chain(18), "@/x.css")).toEqual([]);
	});

	it("loads each config of an `extends` graph that loops once, however it branches", () => {
		// Every file extends every file: TypeScript reads each once and reports the
		// cycle. Followed to the depth cap instead, six ways at every hop, this is
		// millions of loads.
		const reads = memoryTree(
			everyConfig(["tsconfig", "a", "b", "c", "d", "e"], (name, all) => ({
				extends: all,
				...(name === "e" ? { compilerOptions: { paths: { "@/*": ["./src/*"] } } } : {}),
			})),
		);
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/x.css"]);
		expect(readTwice(reads.reads), "no file is read twice").toEqual([]);
	});

	it("answers a config in an `extends` cycle the same, whichever config was asked first", () => {
		const cycle = (): AliasFileReads =>
			memoryTree({
				"/p/a/tsconfig.json": json({
					extends: "../b/tsconfig.json",
					compilerOptions: { paths: { "@/*": ["./src/*"] } },
				}),
				"/p/b/tsconfig.json": json({ extends: "../a/tsconfig.json" }),
			});
		const fromB = mapped(cycle(), "@/x.css", "/p/b", null);
		expect(fromB).toEqual(["/p/a/src/x.css"]);

		const aliases = createPathAliases(cycle());
		expect(aliases.lookup("@/x.css", "/p/a", { root: null }).files).toEqual(["/p/a/src/x.css"]);
		expect(aliases.lookup("@/x.css", "/p/b", { root: null }).files).toEqual(fromB);
	});

	it("counts the hops of an `extends` chain from the config asked, whichever was asked first", () => {
		// Eighteen files in a chain: the file holding `paths` is past the cap from
		// c0, and within it from c1.
		const chain = (): AliasFileReads =>
			memoryTree(extendsChain(18, (i) => `/p/c${i}/tsconfig.json`));
		const fresh = mapped(chain(), "@/x.css", "/p/c1", null);
		expect(fresh).toEqual(["/p/c17/src/x.css"]);

		const aliases = createPathAliases(chain());
		expect(aliases.lookup("@/x.css", "/p/c0", { root: null }).files).toEqual([]);
		expect(aliases.lookup("@/x.css", "/p/c1", { root: null }).files).toEqual(fresh);
	});

	it("visits each config of a `references` graph that loops once", () => {
		const reads = memoryTree(
			everyConfig(["tsconfig", "a", "b", "c", "d", "e"], (_name, all) => ({
				files: [],
				references: all.map((path) => ({ path })),
			})),
		);
		expect(mapped(reads, "@/x.css")).toEqual([]);
		expect(readTwice(reads.reads), "no file is read twice").toEqual([]);
	});

	it("takes an exact key before a pattern, then the pattern with the longest prefix, the first written on a tie", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({
				compilerOptions: {
					paths: {
						"*": ["./vendor/*"],
						"@/*": ["./src/*"],
						"@/ui/*": ["./packages/ui/*"],
						"@/ui/button.css": ["./exact.css"],
						"#a/*": ["./first/*"],
						"#a/*.css": ["./second/*.css"],
						"x/*/y/*": ["./two-stars/*"],
					},
				},
			}),
		});
		expect(mapped(reads, "@/ui/card.css")).toEqual(["/p/packages/ui/card.css"]);
		expect(mapped(reads, "@/ui/button.css")).toEqual(["/p/exact.css"]);
		expect(mapped(reads, "@/styles/a.css")).toEqual(["/p/src/styles/a.css"]);
		expect(mapped(reads, "#a/x.css")).toEqual(["/p/first/x.css"]);
		expect(mapped(reads, "pkg/theme.css")).toEqual(["/p/vendor/pkg/theme.css"]);
		// A key with two stars matches nothing at all, as in TypeScript.
		expect(mapped(reads, "x/1/y/2")).toEqual(["/p/vendor/x/1/y/2"]);
	});

	it("lists every target of the key in the order written, the star substituted in the first place it is", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({
				compilerOptions: {
					paths: { "@/*": ["./generated/*", "./src/*", "./fixed.css", "./two/*/and/*"] },
				},
			}),
		});
		expect(mapped(reads, "@/x.css")).toEqual([
			"/p/generated/x.css",
			"/p/src/x.css",
			"/p/fixed.css",
			"/p/two/x.css/and/*",
		]);
		// A star that matched nothing is not substituted at all — TypeScript's own
		// reading, which only a file named `*` could satisfy.
		expect(mapped(reads, "@/")).toEqual([
			"/p/generated/*",
			"/p/src/*",
			"/p/fixed.css",
			"/p/two/*/and/*",
		]);
	});

	it("maps nothing from `baseUrl` alone: a bare specifier stays a package", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ compilerOptions: { baseUrl: "./src" } }),
		});
		expect(mapped(reads, "styles/tokens.css")).toEqual([]);
	});

	it("follows a solution-style config's references in order, to the first that declares `paths`", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({
				files: [],
				references: [
					{ path: "./tsconfig.node.json" },
					{ path: "./tsconfig.app.json" },
					{ path: "./web" },
				],
			}),
			"/p/tsconfig.node.json": json({ compilerOptions: { types: ["node"] } }),
			"/p/tsconfig.app.json": json({
				compilerOptions: { baseUrl: ".", paths: { "@/*": ["./src/*"] } },
			}),
			"/p/web/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./web-src/*"] } } }),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/src/x.css"]);
	});

	it("follows references only from a solution — a config that holds no files", () => {
		const reads = memoryTree({
			// An app's own config: it holds its files, so its options are theirs,
			// whatever it references. TypeScript reads none of the package's `paths`
			// for the app's files.
			"/m/apps/web/tsconfig.json": json({
				compilerOptions: { strict: true },
				include: ["src"],
				references: [{ path: "../../packages/ui" }],
			}),
			"/m/packages/ui/tsconfig.json": json({
				compilerOptions: { composite: true, paths: { "@/*": ["./src/*"] } },
			}),
			// `files: []` alongside an `include` of its own is not one either.
			"/n/tsconfig.json": json({ files: [], include: ["src"], references: [{ path: "./ui" }] }),
			"/n/ui/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
			// An empty `include` is no files: Nx writes that for a solution.
			"/x/tsconfig.json": json({ files: [], include: [], references: [{ path: "./app" }] }),
			"/x/app/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		expect(mapped(reads, "@/t.css", "/m/apps/web/src", null)).toEqual([]);
		expect(mapped(reads, "@/t.css", "/n/src", null)).toEqual([]);
		expect(mapped(reads, "@/t.css", "/x/src", null)).toEqual(["/x/app/src/t.css"]);
	});

	it("reads a solution's own references, and not a referenced solution's", () => {
		// The files asking are the root's; the projects a nested solution names hold
		// files of theirs, and TypeScript takes none of their options for these.
		const reads = memoryTree({
			"/p/tsconfig.json": json({ files: [], references: [{ path: "./a" }] }),
			"/p/a/tsconfig.json": json({ files: [], references: [{ path: "./b" }] }),
			"/p/a/b/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		expect(mapped(reads, "@/t.css", "/p/src", null)).toEqual([]);
	});

	it("reads a reference that names a folder as that folder's tsconfig.json", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ files: [], references: [{ path: "./web" }] }),
			"/p/web/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		expect(mapped(reads, "@/x.css")).toEqual(["/p/web/src/x.css"]);
	});

	it("uses the nearest config, so a monorepo app's own `@/*` applies to its own files", () => {
		const reads = memoryTree({
			"/m/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./packages/shared/*"] } } }),
			"/m/apps/web/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
			"/m/apps/docs/jsconfig.json": json({
				compilerOptions: { paths: { "@/*": ["./content/*"] } },
			}),
			"/m/apps/both/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./ts/*"] } } }),
			"/m/apps/both/jsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./js/*"] } } }),
		});
		const at = (dir: string) => mapped(reads, "@/x.css", dir, null);
		expect(at("/m/apps/web/src/styles")).toEqual(["/m/apps/web/src/x.css"]);
		expect(at("/m/apps/docs")).toEqual(["/m/apps/docs/content/x.css"]);
		expect(at("/m/apps/both")).toEqual(["/m/apps/both/ts/x.css"]);
		expect(at("/m/packages/ui")).toEqual(["/m/packages/shared/x.css"]);
	});

	it("skips a config that is not JSON, and a base that is not, rather than throwing", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": "{ this is not json",
			"/q/tsconfig.json": json({
				extends: "./broken.json",
				compilerOptions: { paths: { "@/*": ["./src/*"] } },
			}),
			"/q/broken.json": "{",
		});
		expect(mapped(reads, "@/x.css")).toEqual([]);
		expect(mapped(reads, "@/x.css", "/q/src", null)).toEqual(["/q/src/x.css"]);
	});

	it("reads a config again when a file it rests on changes, and not otherwise", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ extends: "./base.json" }),
			"/p/base.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		const aliases = createPathAliases(reads);
		const lookup = () => aliases.lookup("@/x.css", "/p/src", { root: null }).files;
		expect(lookup()).toEqual(["/p/src/x.css"]);
		const readsBefore = reads.reads.length;
		expect(lookup()).toEqual(["/p/src/x.css"]);
		expect(reads.reads.length, "kept while nothing it read changed").toBe(readsBefore);
		reads.write("/p/base.json", json({ compilerOptions: { paths: { "@/*": ["./lib/*"] } } }));
		expect(lookup()).toEqual(["/p/lib/x.css"]);
	});

	it("says what its answer rests on: every config it read, and every nearer place one was not", () => {
		const reads = memoryTree({
			"/p/rainbowindex.json": json({ aliases: { "~": "src" } }),
			"/p/tsconfig.json": json({ extends: "./base.json" }),
			"/p/base.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		const lookup = createPathAliases(reads).lookup("@/x.css", "/p/src/styles", { root: "/p" });
		expect([...lookup.restsOn].sort()).toEqual([
			"/p/base.json",
			"/p/rainbowindex.json",
			"/p/src/jsconfig.json",
			"/p/src/styles/jsconfig.json",
			"/p/src/styles/tsconfig.json",
			"/p/src/tsconfig.json",
			"/p/tsconfig.json",
		]);
		// With nothing declared anywhere, it rests on every place a config could
		// appear: declaring one is a change to one of them.
		const bare = createPathAliases(memoryTree({})).lookup("@/x.css", "/p", { root: "/p" });
		expect([...bare.restsOn].sort()).toEqual([
			"/jsconfig.json",
			"/p/jsconfig.json",
			"/p/rainbowindex.json",
			"/p/tsconfig.json",
			"/tsconfig.json",
		]);
	});

	it("keeps what it first read when the host gives no stamps", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		const aliases = createPathAliases({ readFile: reads.readFile });
		expect(aliases.lookup("@/x.css", "/p", { root: null }).files).toEqual(["/p/src/x.css"]);
		reads.write("/p/tsconfig.json", json({ compilerOptions: { paths: { "@/*": ["./lib/*"] } } }));
		expect(aliases.lookup("@/x.css", "/p", { root: null }).files).toEqual(["/p/src/x.css"]);
	});
});

describe("what a lookup says about the aliases that matched", () => {
	it("names each alias that matched, where it is declared, and the files it maps to", () => {
		const reads = memoryTree({
			"/p/rainbowindex.json": json({ aliases: { "@": "app" } }),
			"/p/tsconfig.json": json({ extends: "./config/base.json" }),
			"/p/config/base.json": json({ compilerOptions: { paths: { "@/*": ["../src/*"] } } }),
		});
		const lookup = createPathAliases(reads).lookup("@/t.css", "/p/src", {
			root: "/p",
			aliases: { "@": "/opt" },
		});
		expect(lookup.matches).toEqual([
			{ key: "@", declaredIn: "the `aliases` option", files: ["/opt/t.css"] },
			{ key: "@", declaredIn: "/p/rainbowindex.json", files: ["/p/app/t.css"] },
			// Declared in the base the tsconfig extends, not the tsconfig itself.
			{ key: "@/*", declaredIn: "/p/config/base.json", files: ["/p/src/t.css"] },
		]);
		expect(lookup.files).toEqual(["/opt/t.css", "/p/app/t.css", "/p/src/t.css"]);
	});

	it("reads css-loader's `~` off before the aliases, so a declared `@/*` answers `~@/`", () => {
		const reads = memoryTree({
			"/p/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		const lookup = createPathAliases(reads).lookup("~@/t.css", "/p/src", { root: null });
		expect(lookup.files).toEqual(["/p/src/t.css"]);
		expect(lookup.packageName).toBe("@/t.css");
	});

	it("reads none of the declared aliases for a scope that asks for none, as Vite's does", () => {
		const reads = memoryTree({
			"/p/rainbowindex.json": json({ aliases: { "@": "app" } }),
			"/p/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
		});
		const lookup = createPathAliases(reads).lookup("@/t.css", "/p/src", {
			root: "/p",
			aliases: { "@": "/opt" },
			declared: false,
		});
		expect(lookup.files).toEqual(["/opt/t.css"]);
		expect(lookup.restsOn).toEqual([]);
		expect(reads.reads, "and reads none of their files").toEqual([]);
	});
});

describe("rainbowindex.json `aliases`, and aliases given in code", () => {
	it("matches a key whole or before a `/`, the first key written that does", () => {
		const reads = memoryTree({
			"/p/rainbowindex.json": json({
				aliases: {
					"@": "src",
					"@/components": "lib/components",
					"~/": "src",
					"#styles": "src/styles/index.css",
				},
			}),
		});
		expect(mapped(reads, "@/styles/tokens.css")).toEqual(["/p/src/styles/tokens.css"]);
		// `@` is written first, so it answers — the bundler's object form — even
		// for the specifier a later key names whole.
		expect(mapped(reads, "@/components/x.css")).toEqual(["/p/src/components/x.css"]);
		expect(mapped(reads, "@/components")).toEqual(["/p/src/components"]);
		expect(mapped(reads, "~/x.css")).toEqual(["/p/src/x.css"]);
		expect(mapped(reads, "#styles")).toEqual(["/p/src/styles/index.css"]);
		// Neither a scoped package nor a longer name is `@` or `#styles`.
		expect(mapped(reads, "@scope/pkg/x.css")).toEqual([]);
		expect(mapped(reads, "#stylesheet.css")).toEqual([]);
	});

	it("reads a value from the file's folder, `..` included", () => {
		const reads = memoryTree({
			"/m/apps/web/rainbowindex.json": json({ aliases: { "@shared": "../../shared/styles" } }),
		});
		expect(mapped(reads, "@shared/tokens.css", "/m/apps/web/src", "/m/apps/web")).toEqual([
			"/m/shared/styles/tokens.css",
		]);
	});

	it("comes before tsconfig's `paths`, and the aliases given in code before both", () => {
		const reads = memoryTree({
			"/p/rainbowindex.json": json({ aliases: { "@": "from-json" } }),
			"/p/tsconfig.json": json({ compilerOptions: { paths: { "@/*": ["./from-tsconfig/*"] } } }),
		});
		const aliases = createPathAliases(reads);
		expect(aliases.lookup("@/x.css", "/p/src", { root: "/p" }).files).toEqual([
			"/p/from-json/x.css",
			"/p/from-tsconfig/x.css",
		]);
		expect(
			aliases.lookup("@/x.css", "/p/src", { root: "/p", aliases: { "@": "/abs/from-code" } }).files,
		).toEqual(["/abs/from-code/x.css", "/p/from-json/x.css", "/p/from-tsconfig/x.css"]);
		// A lookup with no project reads no rainbowindex.json.
		expect(aliases.lookup("@/x.css", "/p/src", { root: null }).files).toEqual([
			"/p/from-tsconfig/x.css",
		]);
	});

	it("reads no aliases from a rainbowindex.json that cannot be used — the lookup reports it", () => {
		const reads = memoryTree({ "/p/rainbowindex.json": json({ aliases: { "@": "/absolute" } }) });
		expect(mapped(reads, "@/x.css")).toEqual([]);
	});
});

/**
 * Every relative link in the documentation resolves to a file that exists.
 *
 * The docs site that renders `docs/*.md` lives in its own repository, so no
 * build of this one fails on a broken relative link. This is that gate, as a
 * unit test.
 *
 * Absolute URLs are not checked — this is about links whose target is a file
 * in this repository, which is the half that can be verified offline and the
 * half that rots when a file is renamed.
 *
 * A link's `#section` is checked too, wherever it points into a markdown file
 * of this repository, the page it is on included: against the anchors GitHub
 * gives that file's headings, by the rule `anchorsOf` states
 * (scripts/lib/docs.mjs). The rule itself is held at the end of this file.
 */

import { existsSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorsOf } from "../../scripts/lib/docs.mjs";
import { linksOf, readRepoFile, repoFiles, repoPath } from "../helpers/repo.js";

/** One link a checked page makes, both paths relative to the checkout's root. */
interface Link {
	/** The file the link is written in. */
	readonly source: string;
	/** The link target, verbatim. */
	readonly target: string;
	/** The path the target's file part resolves to: the source itself for `#section` alone. */
	readonly resolved: string;
	/** The `#section` part, as written, or null. */
	readonly anchor: string | null;
}

/**
 * Every link from the root pages and all of `docs/` to a path in this
 * repository — not a URL — read once for every test below.
 */
const LINKS: readonly Link[] = repoFiles(["*.md", "docs/**/*.md"]).flatMap((source) =>
	linksOf(readRepoFile(source))
		.filter(({ target }) => !/^(?:https?:|mailto:)/.test(target))
		.map(({ target }): Link => {
			const hash = target.indexOf("#");
			const path = hash === -1 ? target : target.slice(0, hash);
			return {
				source,
				target,
				resolved: path === "" ? source : posix.join(posix.dirname(source), path),
				anchor: hash === -1 ? null : target.slice(hash + 1),
			};
		}),
);

/** The links to a file: every one but a bare `#section`. */
const fileLinks = LINKS.filter((link) => !link.target.startsWith("#"));

/**
 * The links with a `#section` into a markdown file that exists: a link to a
 * missing file is the first test's failure, not this one's.
 */
const anchorLinks = LINKS.filter(
	(link) =>
		link.anchor !== null && link.resolved.endsWith(".md") && existsSync(repoPath(link.resolved)),
);

describe("documentation links", () => {
	it("resolve to files that exist", () => {
		const broken = fileLinks
			.filter((link) => !existsSync(repoPath(link.resolved)))
			.map((link) => `${link.source} -> ${link.target}`);
		expect(broken).toEqual([]);
	});

	it("check something, so a silent change to the link reader cannot pass this suite", () => {
		// A guard on the guard: if the reader stops finding links, the tests
		// around it go green while checking nothing at all.
		expect(fileLinks.length).toBeGreaterThan(50);
		expect(anchorLinks.length).toBeGreaterThan(50);
	});

	it("name a heading of the markdown file they point into", () => {
		const anchors = new Map<string, readonly string[]>();
		const unnamed = anchorLinks
			.filter(({ resolved, anchor }) => {
				if (!anchors.has(resolved)) anchors.set(resolved, anchorsOf(readRepoFile(resolved)));
				return !(anchors.get(resolved) ?? []).includes(decodeURIComponent(anchor ?? ""));
			})
			.map(({ source, target }) => `${source} -> ${target}`);
		expect(unnamed).toEqual([]);
	});
});

describe("the anchors a page's headings get", () => {
	// Every heading, whatever its depth, named by the text as it renders, and a
	// repeat numbered across all of them.
	it("are every heading's, a repeat numbered across every depth", () => {
		const page = [
			"# Title",
			"## Props",
			"#### Props",
			"### Props",
			"```sh",
			"## not a heading",
			"```",
			"### `@import`",
			"## The `[RI-2004]` warning",
			"## Typing a component's props",
			"### A [link](x.md) here",
			"## snake_case name",
			"## Colors & fonts",
			"### The ` padded ` span",
		].join("\n");
		expect(anchorsOf(page)).toEqual([
			"title",
			"props",
			"props-1",
			"props-2",
			"import",
			"the-ri-2004-warning",
			"typing-a-components-props",
			"a-link-here",
			"snake_case-name",
			"colors--fonts",
			"the-padded-span",
		]);
	});

	it("take the first free number after a name already given, as GitHub's slugger does", () => {
		expect(anchorsOf("## Foo-1\n## Foo\n## Foo\n##### Foo")).toEqual([
			"foo-1",
			"foo",
			"foo-2",
			"foo-3",
		]);
	});

	it("read a heading with up to three spaces before it, and its closing run of `#`", () => {
		expect(anchorsOf("   ### Indented ###\n    ## Code, not a heading")).toEqual(["indented"]);
	});

	it("refuse a heading whose markup the rule is not stated for, rather than guess", () => {
		expect(() => anchorsOf("## An *emphasised* word")).toThrow(
			/markup the anchor rule is not stated for/,
		);
	});

	it("ends a fence only on a run of its own marker at least as long", () => {
		const page = [
			"## Before",
			"~~~md",
			"```",
			"## Not a heading",
			"~~~",
			"## After",
			"````",
			"```",
			"## Also not",
			"````",
			"## End",
		].join("\n");
		expect(anchorsOf(page)).toEqual(["before", "after", "end"]);
	});
});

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
 * (helpers/checkout/docs.ts), whose own suite holds the rule.
 */

import { existsSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorsOf, linksOf } from "../helpers/checkout/docs.js";
import { holdKnown } from "../helpers/checkout/policy.js";
import { readRepoFile, repoFiles, repoPath } from "../helpers/checkout/repo.js";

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
		// around it go green while checking nothing at all. So it must find
		// these: a link to a page, one to a page's section, and one to a
		// section of its own page.
		const found = (links: readonly Link[]) =>
			links.map(({ source, target }) => ({ where: source, text: target }));
		holdKnown(found(fileLinks), [{ where: "README.md", text: "docs/README.md" }]);
		holdKnown(found(anchorLinks), [
			{ where: "README.md", text: "docs/theming.md#elevation-shadows" },
			{ where: "docs/cli.md", text: "#build" },
		]);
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

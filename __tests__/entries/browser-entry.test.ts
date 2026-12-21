/**
 * The `browser` condition's entry (src/entries/browser.ts): the client-safe
 * surface, a default export that refuses to stand for the PostCSS plugin, and
 * the snapshot functions a client publishes a build's theme through.
 */

import { describe, expect, it, test } from "vitest";
import browserDefault, {
	hydrateSnapshot,
	publishSnapshot,
	ri,
	type SerializedSnapshot,
	safelist,
	serializeSnapshot,
} from "../../src/entries/browser.js";
import { consoleFromHere } from "../helpers/kit/console.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { publishEmptyAfterEach, snapshotOf } from "../helpers/engine/merge.js";

describe("rainbowindex/browser entry", () => {
	test("re-exports the client-safe surface", () => {
		expect(safelist("flex", false, "px-4")).toBe("flex px-4");
		expect(ri("px-2 py-1", "p-4")).toBe("p-4");
	});

	test("default export fails loudly instead of resolving the PostCSS plugin", () => {
		// Browser bundles must not silently no-op when someone does
		// `import rainbowindex from "rainbowindex"` in client code.
		const printed = consoleFromHere();
		expect(() => browserDefault()).toThrow(throwsDiagnostic("RI-2003"));
		// What it says is thrown whole, with what to write instead, and said once.
		expect(() => browserDefault()).toThrow("named imports");
		expect(printed.warns).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Theme-aware ri() on the client
// ---------------------------------------------------------------------------

/**
 * The browser entry never runs a compile, so the module state ri() reads is
 * empty. Every text size, weight, font slot, and bare color name is
 * project-defined, so a client-side `ri("text-lg text-white")` would classify
 * `text-lg` as a color and drop it — silently, since devWarn is stripped from
 * production bundles.
 *
 * A snapshot that survives JSON is what carries the theme across: the build
 * side serializes it, the client hydrates and publishes it before any ri()
 * call. The three functions that do it are named imports above, so removing
 * one from the browser entry fails here, at typecheck and at import.
 */
describe("client-side ri() honors a published theme snapshot", () => {
	// Module-level state: the empty default is put back after each test, so the
	// tests above stay independent of the order this file runs in.
	publishEmptyAfterEach();

	it("client ri() keeps a project text size", () => {
		// The build side: a theme with one project-defined text size.
		const built = snapshotOf("@text { lg: 1.125rem, 1.5; }");

		// Over the wire, through the entry's own functions, then published by the
		// client before the first ri() call.
		const wire = JSON.parse(JSON.stringify(serializeSnapshot(built))) as SerializedSnapshot;
		publishSnapshot(hydrateSnapshot(wire));

		// `text-lg` is a size and `text-white` a color: different properties, so
		// neither wins and both survive.
		expect(ri("text-lg text-white")).toBe("text-lg text-white");
	});
});

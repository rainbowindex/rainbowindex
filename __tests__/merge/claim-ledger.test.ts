/**
 * The claim ledger holds itself to the tables it shapes (scripts/lib/claims.mjs):
 * both tables are derived under it, so a stale entry fails `pnpm gen --check`
 * rather than riding along as a reason nothing needs.
 */

import { describe, expect, test } from "vitest";
import {
	allowanceOf,
	claimLedger,
	type LedgerEntry,
	overridesFor,
} from "../../scripts/lib/claims.mjs";

/** What closing a ledger over `claims` (key → each probe's emission) throws, or "ok". */
function close(ledger: readonly LedgerEntry[], claims: Record<string, string[][]>): string {
	const derived = claimLedger(ledger);
	for (const [key, emitted] of Object.entries(claims)) derived.claim(key, emitted);
	try {
		derived.close();
		return "ok";
	} catch (error) {
		return (error as Error).message;
	}
}

describe("claim ledger", () => {
	test("a root names every reading of it, and a reading only itself", () => {
		const root = { keys: ["outline"], reason: "root", effect: { drop: ["x"] } };
		const reading = { keys: ["outline:bare"], reason: "reading", effect: { drop: ["y"] } };
		expect(overridesFor([root, reading], "outline")).toEqual([root]);
		expect(overridesFor([root, reading], "outline:bare")).toEqual([root, reading]);
		expect(overridesFor([root, reading], "outline-offset")).toEqual([]);
	});

	test("a note shapes no claim", () => {
		const note = { keys: ["ring"], reason: "why" };
		expect(overridesFor([note], "ring")).toEqual([]);
		expect(close([note], { ring: [["box-shadow"]] })).toBe("ok");
	});

	test("an override another one already covers is the no-op it is", () => {
		const ledger = [
			{ keys: ["a"], reason: "first", effect: { drop: ["x"] } },
			{ keys: ["a"], reason: "second", effect: { drop: ["x"] } },
		];
		expect(close(ledger, { a: [["x", "y"]] })).toBe(
			"The claim override for a changes nothing — delete it",
		);
	});

	test("an entry names a key the table claims", () => {
		expect(close([{ keys: ["b"], reason: "note" }], { a: [["x"]] })).toBe(
			"The claim ledger names b, which the table does not claim",
		);
	});

	test("a note does not repeat a key an override gives its reason for", () => {
		const ledger = [
			{ keys: ["a"], reason: "note" },
			{ keys: ["a"], reason: "override", effect: { drop: ["x"] } },
		];
		expect(close(ledger, { a: [["x", "y"]] })).toBe(
			"a has both a note and an override — the override carries the reason",
		);
	});

	test("probes of one key that emit different properties need a waiver", () => {
		const claims = { "bg-conic:slash": [["background-image"], ["background-image", "--p"]] };
		expect(close([], claims)).toMatch(/^Readings whose probes emit different properties/);
		const waiver = { keys: ["bg-conic:slash"], reason: "why", over: true } as const;
		expect(close([waiver], claims)).toBe("ok");
		expect(close([waiver], { "bg-conic:slash": [["background-image"]] })).toBe(
			"The claim override for bg-conic:slash changes nothing — delete it",
		);
	});

	test("an allowance is what the overrides do to a claim", () => {
		const ledger: readonly LedgerEntry[] = [
			{ keys: ["space-x"], reason: "scoped", effect: { namespace: "space", drop: ["--r"] } },
			{ keys: ["outline-hidden"], reason: "replaced", effect: { replace: ["outline-style"] } },
			{ keys: ["filter-none"], reason: "reset", effect: { add: ["--ri-blur"] } },
		];
		const space = allowanceOf(ledger, "space-x");
		expect([space.drops("--r"), space.drops("margin-inline-start"), space.over]).toEqual([
			true,
			false,
			false,
		]);
		const hidden = allowanceOf(ledger, "outline-hidden");
		expect([hidden.drops("outline"), hidden.adds("outline-style"), hidden.adds("outline")]).toEqual(
			[true, true, false],
		);
		const reset = allowanceOf(ledger, "filter-none");
		expect([reset.adds("--ri-blur"), reset.drops("filter")]).toEqual([true, false]);
	});
});

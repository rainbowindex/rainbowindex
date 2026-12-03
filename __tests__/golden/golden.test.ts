/**
 * Golden output tests — the whole emitted stylesheet, per fixture.
 *
 * The unit suite asserts fragments: that a rule contains a declaration, that a
 * warning fires. Nothing asserted the complete output, so a change that moved,
 * reordered, or silently dropped a declaration could pass everything. These
 * fixtures close that gap: each one compiles a small but realistic project and
 * diffs the entire stylesheet against a committed `expected.css`. What a
 * fixture is, and how it compiles, is `fixtures.ts`.
 *
 * After an intentional change to emitted CSS:
 *
 *   pnpm test:golden:update
 *
 * Then read the `expected.css` diff. That diff IS the change — anything in it
 * you did not mean to do is a bug in `src/`, not in the fixture.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileFixture, FIXTURES, FIXTURES_DIR } from "./fixtures.js";

describe("golden output", () => {
	it("has fixtures to check", () => {
		// A glob that silently matches nothing would make this whole file a no-op.
		expect(FIXTURES.length).toBeGreaterThan(0);
	});

	for (const name of FIXTURES) {
		const dir = join(FIXTURES_DIR, name);
		it(`${name} emits the committed stylesheet`, async () => {
			await expect(await compileFixture(dir)).toMatchFileSnapshot(join(dir, "expected.css"));
		});
	}
});

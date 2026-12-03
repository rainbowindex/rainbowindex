/**
 * The `@apply` step is one step: every surface that expands an `@apply`
 * resolves its classes through `resolveAppliedClasses`, and every surface that
 * emits the rules sorts them through `bucketAppliedClasses` (both
 * src/cascade/apply.ts). A guard over src/, beside the other source policies;
 * what an applied class becomes is apply/expansion.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { sourceGraph } from "../helpers/repo.js";

/** The modules under src/ that read `name` from `module` (both under src/), by the import graph. */
const readersOf = (module: string, name: string): string[] =>
	sourceGraph()
		.filter(
			({ to, names }) =>
				to === module && (names === "*" || names.some((read) => read.name === name)),
		)
		.map(({ from }) => from)
		.sort();

describe("every surface that expands an @apply", () => {
	/** The surfaces that emit the rules an `@apply` makes. */
	const EMITTING = ["cascade/custom-body.ts", "integrations/postcss/apply.ts"];

	it("resolves its classes through the one step (cascade/apply.ts)", () => {
		// A surface that wrote the step again — parse, resolve, report — could skip
		// the per-family weight check every other surface runs. The words an
		// unresolved `@apply` class is reported in are private to the step, so a
		// surface that reports one has gone through it; what is left to hold is
		// that no other module resolves a class itself. Markup's entry resolves
		// the one class it compiles, and the step resolves each class of a list.
		expect(readersOf("cascade/resolve-class.ts", "resolveClass")).toEqual([
			"cascade/apply.ts",
			"engine/class-entry.ts",
		]);
		expect(readersOf("cascade/apply.ts", "resolveAppliedClasses")).toEqual(
			expect.arrayContaining(EMITTING),
		);
	});

	it("that emits rules sorts its classes into them through the one bucketing (cascade/apply.ts)", () => {
		// A body emitted a block per variant class while a stylesheet emitted a
		// rule per variant stack, so `refused:(a b)` was two rules in a utility
		// and one in a skin. Both emitting surfaces sort through
		// `bucketAppliedClasses`; the pipeline's check emits nothing.
		expect(readersOf("cascade/apply.ts", "bucketAppliedClasses")).toEqual(EMITTING);
	});
});

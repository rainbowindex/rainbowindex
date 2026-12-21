/**
 * The `@apply` step is one step: every surface that expands an `@apply`
 * resolves its classes through `resolveAppliedClasses` (src/cascade/apply.ts),
 * and every surface that emits the rules places them through `planApply`
 * (src/cascade/apply-plan.ts). Resolving a class is one composition too: a
 * utility and its variant stack meet in `resolveClass`
 * (src/cascade/resolve-class.ts). A guard over src/, read off the import graph
 * by who reads each name; what an applied class becomes is
 * apply/expansion.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { importersOf } from "../helpers/checkout/module-graph.js";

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
		expect(importersOf("cascade/resolve-class.ts", "resolveClass")).toEqual([
			"cascade/apply.ts",
			"engine/class-entry.ts",
		]);
		expect(importersOf("cascade/apply.ts", "resolveAppliedClasses")).toEqual(
			expect.arrayContaining(EMITTING),
		);
	});

	it("that emits rules sorts and places its classes through the one plan (cascade/apply-plan.ts)", () => {
		// A body emitted a block per variant class while a stylesheet emitted a
		// rule per variant stack, so `refused:(a b)` was two rules in a utility
		// and one in a skin. Both emitting surfaces sort and place through
		// `planApply`; the pipeline's check emits nothing.
		expect(importersOf("cascade/apply-plan.ts", "planApply")).toEqual(EMITTING);
	});
});

describe("resolving a class", () => {
	it("composes its variant stack with its utility in one module (cascade/resolve-class.ts)", () => {
		// The other half of "no other module resolves a class itself": nothing
		// else reads the variant stack to wrap what a utility returned. Markup's
		// entry reads it only for a class that emits nothing, whose selector
		// still carries its variants.
		expect(importersOf("cascade/variants.ts", "resolveVariantStack")).toEqual([
			"cascade/resolve-class.ts",
			"engine/class-entry.ts",
		]);
	});
});

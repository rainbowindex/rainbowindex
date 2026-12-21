/**
 * The order a compile says its diagnostics in, declared once, and the one
 * report that keeps it.
 *
 * The sink a compile ends in deduplicates first-wins and holds a budget, so the
 * order its diagnostics reach it in is part of what they are: which of two
 * texts survives, which advice falls past the budget. Stages do not run in that
 * order — the parser before the resolver whose warnings come first, the fonts
 * while the classes are collected, the compile before the assembly it is said
 * after — so each step of a compile opens a {@link Staged} report over its own
 * list in {@link COMPILE_ORDER}, each stage reports to its own place in it, and
 * the report hands them on in the declared order, whatever order they ran in.
 *
 * A stage that holds what it found from before — a memoized reading, the
 * `@import`s a stylesheet's reading raised — replays the list into its place
 * (`replay`, report.ts). Within one stage, diagnostics are said in the order
 * they are reported.
 */

import type { Diagnostic } from "../diagnostics.js";
import { type Report, replay } from "../report.js";

/**
 * Every step of a compile, outermost first, and the stages each says its
 * diagnostics in. A stage that shares its name with a step — the entry's
 * `render`, the render's `assembly` — is that step, said whole in its place,
 * so the lists read as one tree:
 *
 * - `analysis`: the resolver, the parser, the inert `@reference`s (RI-1617),
 *   then what the `ri-disable` comments raised. The sink is built from it, and
 *   holds the entry's `@import`s (`analyzeEntry`) next.
 * - `entry`: what collecting the classes found — the scan's, a surface's
 *   rejected patterns ahead of it — then the fonts', then the render's.
 * - `render`: the user CSS's own `@apply`, its CSS functions, the assembly,
 *   then the compile of the classes, though the compile runs first.
 * - `assembly`: the fonts it writes, the CSS functions in what the theme wrote,
 *   then the contrast check.
 * - `referencing`, a referencing stylesheet's own compile: what reading its
 *   `ri-disable` comments raised, then its theme's problems.
 */
const COMPILE_ORDER = {
	analysis: ["resolver", "parser", "references", "comments"],
	entry: ["classes", "fonts", "render"],
	render: ["apply", "functions", "assembly", "compile"],
	assembly: ["fonts", "functions", "contrast"],
	referencing: ["comments", "theme"],
} as const;

/** A step of a compile that says its diagnostics in an order of its own. */
type CompileStep = keyof typeof COMPILE_ORDER;

/** The stages of `step`, as {@link COMPILE_ORDER} lists them. */
type StageOf<Step extends CompileStep> = (typeof COMPILE_ORDER)[Step][number];

/** A report whose stages are said in a declared order, whatever order they report in. */
export interface Staged<Stage extends string> {
	/** Where `stage` reports. */
	at(stage: Stage): Report;
	/**
	 * Hand everything heard on to `into`, stage by stage in the declared order,
	 * each stage's in the order it was heard, repeats kept: `into` is the one
	 * that deduplicates.
	 */
	sayTo(into: Report): void;
}

/** A {@link Staged} report over `step`'s stages, in {@link COMPILE_ORDER}. */
export function staged<const Step extends CompileStep>(step: Step): Staged<StageOf<Step>> {
	const order: readonly StageOf<Step>[] = COMPILE_ORDER[step];
	const lists = order.map((stage): [StageOf<Step>, Diagnostic[]] => [stage, []]);
	const heard = Object.fromEntries(lists) as Record<StageOf<Step>, Diagnostic[]>;
	return {
		at(stage) {
			const list = heard[stage];
			return {
				report: (diagnostic) => {
					list.push(diagnostic);
				},
			};
		},
		sayTo(into) {
			for (const stage of order) {
				const list = heard[stage];
				replay(list, into);
				list.length = 0;
			}
		},
	};
}

/**
 * The order a compile says its diagnostics in, and the one report that keeps it.
 *
 * The sink a compile ends in deduplicates first-wins and holds a budget
 * (sink.ts), so the order its diagnostics reach it in is part of what they are:
 * which of two texts survives, which advice falls past the budget. Stages do
 * not run in that order — the parser before the resolver whose warnings come
 * first, the fonts while the classes are collected, the compile before the
 * assembly it is said after — so each stage reports to its own place in a
 * {@link Staged} report, and the report hands them on in the order declared
 * below, whatever order they ran in.
 *
 * The whole order, outermost first; each list is one compile step's own:
 *
 * - the analysis ({@link ANALYSIS_ORDER}): the resolver, the parser, the inert
 *   `@reference`s, the comment readers; then the entry's `@import`s;
 * - after the classes are collected (whose scan reports as it runs), the
 *   fonts, then the render, which run in that order and report straight to the
 *   sink (compile/pipeline.ts);
 * - the render ({@link RENDER_ORDER}): the stylesheet's own `@apply`, the user
 *   CSS's functions, the assembly, the compile of the classes;
 * - the assembly ({@link ASSEMBLY_ORDER}): the fonts it writes, the CSS
 *   functions in what the theme wrote, the contrast check.
 *
 * A step whose stages already run in the order they are said needs none of
 * this: it reports to its sink as it goes.
 */

import type { Diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";

/** The analysis: the resolver's warnings, then the parser's, RI-1617, and what the `ri-disable` comments raised. */
export const ANALYSIS_ORDER = ["resolver", "parser", "references", "comments"] as const;

/** A render: the user CSS's own `@apply`, its functions, then assembly's problems, then the compile's. */
export const RENDER_ORDER = ["apply", "functions", "assembly", "compile"] as const;

/** An assembly: the fonts written, the CSS functions in what the theme wrote, then the contrast check. */
export const ASSEMBLY_ORDER = ["fonts", "functions", "contrast"] as const;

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

/** A {@link Staged} report over `order`. */
export function staged<const Stage extends string>(order: readonly Stage[]): Staged<Stage> {
	const heard = new Map<Stage, Diagnostic[]>(order.map((stage) => [stage, []]));
	const listOf = (stage: Stage): Diagnostic[] => heard.get(stage) as Diagnostic[];
	return {
		at(stage) {
			const list = listOf(stage);
			return {
				report: (diagnostic) => {
					list.push(diagnostic);
				},
			};
		},
		sayTo(into) {
			for (const stage of order) {
				const list = listOf(stage);
				for (const diagnostic of list) into.report(diagnostic);
				list.length = 0;
			}
		},
	};
}

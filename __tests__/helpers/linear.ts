/**
 * A complexity guard, said as one: the reading `run` does grows linearly with
 * its input. A wall-clock bound separates linear from quadratic only on the
 * machine it was measured on, and a guard that leans on the runner's timeout
 * fails as a timeout, which names nothing. This times the same reading at two
 * sizes and holds their ratio: four times the input is about four times the
 * work when it is linear and sixteen when it is quadratic, and the bound sits
 * between, with room for a loaded machine.
 */

import { expect } from "vitest";

/** The most four times the input may cost, as a multiple of the input's cost: linear is 4, quadratic 16. */
const MAX_GROWTH = 8;
/** The least a run is counted as taking, in milliseconds, so a run too quick to time divides nothing. */
const MIN_MS = 5;

/** The fastest of two runs of `run` over `input`, in milliseconds. */
function timed(run: (input: string) => void, input: string): number {
	let best = Number.POSITIVE_INFINITY;
	for (let attempt = 0; attempt < 2; attempt++) {
		const started = performance.now();
		run(input);
		best = Math.min(best, performance.now() - started);
	}
	return Math.max(best, MIN_MS);
}

/**
 * That `run` over `inputOf(4 * n)` costs at most {@link MAX_GROWTH} times what
 * it costs over `inputOf(n)`: `what` names the reading, and is the assertion's
 * message.
 */
export function expectLinear(
	what: string,
	inputOf: (n: number) => string,
	run: (input: string) => void,
	n: number,
): void {
	const small = timed(run, inputOf(n));
	const large = timed(run, inputOf(4 * n));
	expect(
		large / small,
		`${what}: ${small.toFixed(1)} ms, then ${large.toFixed(1)} ms`,
	).toBeLessThan(MAX_GROWTH);
}

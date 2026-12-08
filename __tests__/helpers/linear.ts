/**
 * A complexity guard, said as one: the reading `run` does grows linearly with
 * its input. A wall-clock bound separates linear from quadratic only on the
 * machine it was measured on, and a guard that leans on the runner's timeout
 * fails as a timeout, which names nothing. This times the same reading at two
 * sizes and holds their ratio: four times the input is about four times the
 * work when it is linear and sixteen when it is quadratic, and the bound sits
 * between, with room for a loaded machine.
 *
 * A run is timed in CPU time (`process.cpuUsage`, user and system), not on the
 * clock: the two sizes run seconds apart, and on an oversubscribed machine the
 * clock counts the time other processes took between them. The test runner's
 * forks pool runs each test file in a process of its own, so the process's
 * time is the reading's.
 */

import { expect } from "vitest";

/** The most four times the input may cost, as a multiple of the input's cost: linear is 4, quadratic 16. */
const MAX_GROWTH = 8;
/** The least a run is counted as taking, in milliseconds, so a run too quick to time divides nothing. */
const MIN_MS = 5;

/** The cheaper of two runs of `run` over `input`, in milliseconds of CPU time. */
function timed<I>(run: (input: I) => void, input: I): number {
	let best = Number.POSITIVE_INFINITY;
	for (let attempt = 0; attempt < 2; attempt++) {
		const before = process.cpuUsage();
		run(input);
		const { user, system } = process.cpuUsage(before);
		best = Math.min(best, (user + system) / 1000);
	}
	return Math.max(best, MIN_MS);
}

/**
 * That `run` over `inputOf(4 * n)` costs at most {@link MAX_GROWTH} times what
 * it costs over `inputOf(n)`: `what` names the reading, and is the assertion's
 * message. The input is whatever `run` reads — a text, a list of classes, a
 * tree of files — built before the clock starts; each size is run twice and
 * the cheaper run kept, so what `run` caches is the test's to defeat.
 *
 *     expectLinear("an extends chain", (n) => memoryTree(chain(n)), (tree) => read(tree), 3);
 */
export function expectLinear<I>(
	what: string,
	inputOf: (n: number) => I,
	run: (input: I) => void,
	n: number,
): void {
	const small = timed(run, inputOf(n));
	const large = timed(run, inputOf(4 * n));
	expect(
		large / small,
		`${what}: ${small.toFixed(1)} ms of CPU, then ${large.toFixed(1)} ms`,
	).toBeLessThan(MAX_GROWTH);
}

/**
 * Wait for something another process or a watcher brings about — an output
 * file written, a rebuild logged — polling until it holds, and fail saying
 * what was awaited when it never does.
 *
 * Asserting inside a timer callback throws where no test can catch it, so a
 * failing check surfaced as an unhandled error and left whatever it was
 * waiting on running. Awaited, a timeout here is an ordinary failure of the
 * test, and the `finally` after it still runs.
 */

export interface EventuallyOptions {
	/** How long to keep asking, in milliseconds. */
	readonly timeout?: number;
	/** What to add to the failure: the lines a watcher logged, a child's stderr. */
	readonly detail?: () => string;
}

export async function eventually(
	what: string,
	condition: () => boolean,
	{ timeout = 10_000, detail }: EventuallyOptions = {},
): Promise<void> {
	const interval = 25;
	for (let waited = 0; waited < timeout; waited += interval) {
		if (condition()) return;
		await new Promise((resolve) => setTimeout(resolve, interval));
	}
	if (condition()) return;
	const more = detail === undefined ? "" : ` (${detail()})`;
	throw new Error(`timed out waiting for ${what}${more}`);
}

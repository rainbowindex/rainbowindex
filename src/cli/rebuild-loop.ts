/**
 * When a `--watch` builds: a change starts a build after a debounce, build starts
 * stay a minimum apart, a change during a build owes one more, and nothing starts
 * once the loop is closed. No watcher and no CLI here, so the timing can be run on
 * fake timers (`cli-rebuild-loop.test.ts`).
 */

export interface RebuildLoop {
	/** Something the output depends on changed. */
	changed(): void;
	/** Stop: nothing starts from here on, and the build in flight is waited for, as long as it says. */
	close(): Promise<void>;
}

/** `build` says its own failures, and never rejects. */
export function rebuildLoop(
	build: () => Promise<void>,
	{ debounce = 100, min = 500, closeWait = 5000 } = {},
): RebuildLoop {
	let state: "idle" | "building" | "queued" | "closed" = "idle";
	let timer: ReturnType<typeof setTimeout> | undefined;
	let inFlight: Promise<void> = Promise.resolve();
	let lastStart = 0;

	const start = (): void => {
		state = "building";
		lastStart = Date.now();
		inFlight = build().finally(() => {
			if (state === "closed") return;
			const owed = state === "queued";
			state = "idle";
			if (owed) schedule();
		});
	};

	const schedule = (): void => {
		clearTimeout(timer);
		// Debounce and rate-limit share the one timer: wait out the debounce window,
		// or longer so build starts stay `min` apart.
		timer = setTimeout(
			() => {
				if (state === "idle") start();
				else state = "queued";
			},
			Math.max(debounce, min - (Date.now() - lastStart)),
		);
	};

	let closing: Promise<void> | undefined;
	return {
		changed() {
			if (state !== "closed") schedule();
		},
		close() {
			closing ??= (async () => {
				const building = state === "building" || state === "queued";
				state = "closed";
				clearTimeout(timer);
				if (!building) return;
				let waited: ReturnType<typeof setTimeout> | undefined;
				await Promise.race([
					inFlight,
					new Promise((done) => {
						waited = setTimeout(done, closeWait);
					}),
				]);
				clearTimeout(waited);
			})();
			return closing;
		},
	};
}

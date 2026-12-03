/**
 * The rebuild loop (src/cli/rebuild-loop.ts), with no watcher and no build: when a
 * change starts a build, and that nothing does once the loop is closed. That the
 * real watcher drives it is cli-watch.test.ts's.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rebuildLoop } from "../../src/cli/rebuild-loop.js";

/** A build a case finishes by hand. */
function manualBuild() {
	const finishes: (() => void)[] = [];
	const build = vi.fn(() => new Promise<void>((finish) => finishes.push(finish)));
	return { build, finish: () => finishes.shift()?.() };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("rebuildLoop", () => {
	it("builds once for a burst of changes, after the debounce", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		loop.changed();
		await vi.advanceTimersByTimeAsync(99);
		loop.changed();
		await vi.advanceTimersByTimeAsync(99);
		expect(build).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(build).toHaveBeenCalledTimes(1);
		finish();
		await loop.close();
	});

	it("keeps build starts the minimum apart", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		await vi.advanceTimersByTimeAsync(100);
		finish();
		await vi.advanceTimersByTimeAsync(0);
		loop.changed();
		await vi.advanceTimersByTimeAsync(499);
		expect(build).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(build).toHaveBeenCalledTimes(2);
		finish();
		await loop.close();
	});

	it("owes one more build for changes during a build, however many", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		await vi.advanceTimersByTimeAsync(100);
		loop.changed();
		await vi.advanceTimersByTimeAsync(600);
		loop.changed();
		await vi.advanceTimersByTimeAsync(600);
		expect(build).toHaveBeenCalledTimes(1);
		finish();
		await vi.advanceTimersByTimeAsync(600);
		expect(build).toHaveBeenCalledTimes(2);
		finish();
		await loop.close();
	});

	it("waits for the build in flight when it closes, and no longer than it says", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		await vi.advanceTimersByTimeAsync(100);

		let closed = false;
		const closing = loop.close().then(() => {
			closed = true;
		});
		await vi.advanceTimersByTimeAsync(4999);
		expect(closed).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await closing;
		expect(closed).toBe(true);
		finish();
	});

	it("starts nothing once closed: not for a change while it waits, nor one after", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		await vi.advanceTimersByTimeAsync(100);
		expect(build).toHaveBeenCalledTimes(1);

		const closing = loop.close();
		loop.changed();
		await vi.advanceTimersByTimeAsync(600);
		finish();
		await closing;
		await vi.advanceTimersByTimeAsync(2000);
		loop.changed();
		await vi.advanceTimersByTimeAsync(2000);

		expect(build).toHaveBeenCalledTimes(1);
	});

	it("drops a build it owed when it closes", async () => {
		const { build, finish } = manualBuild();
		const loop = rebuildLoop(build);
		loop.changed();
		await vi.advanceTimersByTimeAsync(100);
		loop.changed();
		await vi.advanceTimersByTimeAsync(600);

		const closing = loop.close();
		finish();
		await closing;
		await vi.advanceTimersByTimeAsync(2000);

		expect(build).toHaveBeenCalledTimes(1);
	});
});

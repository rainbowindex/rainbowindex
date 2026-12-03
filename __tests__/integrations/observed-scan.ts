/**
 * The real `compileScannedProject`, observed: what the PostCSS suites that ask
 * whether a compile ran the scan — an entry does, a referencing stylesheet must
 * not — mock `compile/scan.js` with. One line per suite, hoist-safe, since the
 * factory imports this module itself:
 *
 *     vi.mock("../../src/compile/scan.js", async (original) =>
 *     	(await import("./observed-scan.js")).observeScan(await original()),
 *     );
 *     beforeEach(() => {
	vi.mocked(compileScannedProject).mockClear();
});
 *
 * The clear stays in the suite, on the `compileScannedProject` it imports: a
 * suite that imports this module statically, for a helper of its own, gets the
 * original module rather than the mock.
 */

import { vi } from "vitest";

type ScanModule = typeof import("../../src/compile/scan.js");

/** `actual`, the scan module as it is, with `compileScannedProject` a spy that calls through. */
export function observeScan(actual: ScanModule): ScanModule {
	return { ...actual, compileScannedProject: vi.fn(actual.compileScannedProject) };
}

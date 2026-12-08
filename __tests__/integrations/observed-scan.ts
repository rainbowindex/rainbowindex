/**
 * The real `compileScannedProject`, observed: what the PostCSS suites that ask
 * whether a compile ran the scan — an entry does, a referencing stylesheet must
 * not — mock `compile/scan.js` with: a `vi.mock`, hoist-safe since the factory
 * imports this module itself. The config's `clearMocks` clears the spy before
 * each test, so each test reads only the calls it made:
 *
 *     vi.mock("../../src/compile/scan.js", async (original) =>
 *     	(await import("./observed-scan.js")).observeScan(await original()),
 *     );
 */

import { vi } from "vitest";

type ScanModule = typeof import("../../src/compile/scan.js");

/** `actual`, the scan module as it is, with `compileScannedProject` a spy that calls through. */
export function observeScan(actual: ScanModule): ScanModule {
	return { ...actual, compileScannedProject: vi.fn(actual.compileScannedProject) };
}

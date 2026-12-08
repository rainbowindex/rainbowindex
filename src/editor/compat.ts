/**
 * The editor entry's compatibility exports: what a host still calls to read an
 * older engine, kept apart from the surface so each one's removal condition is
 * stated where it is exported. Nothing inside the engine reads them.
 */

const WARNING_CODE_RE = /^\[(RI-\d{4})\]/;

/**
 * Extract the RI-NNNN code from a warning string, or null. For text that
 * arrives as a string — a PostCSS warning's `text`, a line a host logged —
 * never for a Diagnostic, whose code is a field.
 *
 * The extension reads an older engine's message list through it, an engine
 * without the `diagnostics-only` capability, whose extractor hands back
 * strings. It goes when the extension's engine ladder no longer reaches such an
 * engine.
 */
export function warningCode(message: string): string | null {
	const match = WARNING_CODE_RE.exec(message);
	return match ? match[1] : null;
}

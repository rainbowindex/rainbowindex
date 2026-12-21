/**
 * What either compile of a stylesheet hands its surface, whichever kind it is:
 * the entry's (`EntryCompilation`, compile/scan.ts) or a referencing one's
 * (`ReferencingCompilation`, compile/reference.ts). Both kinds import it, so
 * neither is the other's home.
 */

import type { DiagnosticSink } from "../sink.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";

/**
 * A stylesheet's compile as its surface reads it, so a surface that runs either
 * kind asks `kind` once and reads the rest the same way.
 */
export interface StylesheetCompilation {
	readonly kind: "entry" | "referencing";
	/** The theme the stylesheet compiled against. */
	readonly theme: ResolvedTheme;
	/**
	 * Where its diagnostics are, and where its surface reports what it finds
	 * after: deduplicated, and silenced by its own `ri-disable`.
	 */
	readonly sink: DiagnosticSink;
	/** The stylesheets its theme was read from, in first-visit order: dependencies of this file. */
	readonly imports: readonly string[];
}

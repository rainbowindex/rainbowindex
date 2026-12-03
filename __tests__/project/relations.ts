/**
 * An `EntryRelation` as the project suites build one by hand: the fields a
 * stylesheet that reached nothing has, with a case's own over them — so a
 * field the relation gains is filled here, once, for every suite.
 */

import type { EntryRelation } from "../../src/project/stylesheet.js";

/** A relation that declares nothing and reached nothing, with `overrides` over it. */
export const relation = (overrides: Partial<EntryRelation> = {}): EntryRelation => ({
	declares: false,
	imported: [],
	themeSources: [],
	unreadImports: [],
	standsAlone: false,
	...overrides,
});

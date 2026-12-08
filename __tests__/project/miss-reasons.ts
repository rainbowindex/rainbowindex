/**
 * A resolver that answers each reason an `@import` can open no file, one
 * specifier per reason, and one file: for a suite about what is done with a
 * resolver's answer rather than how a resolver finds it.
 */

import type { AliasMatch } from "../../src/project/path-aliases.js";
import type { ImportResolver } from "../../src/project/resolver.js";

/** `@/*`, declared in `/p/tsconfig.json`, mapping `@/gone.css` where no file is. */
export const DECLARED_ALIAS: AliasMatch = {
	key: "@/*",
	declaredIn: "/p/tsconfig.json",
	files: ["/p/src/gone.css"],
};

/**
 * `./big.css` is over the size limit, `./locked.css` cannot be opened,
 * `@/gone.css` is {@link DECLARED_ALIAS} pointing nowhere, `./a.css` is a file,
 * and anything else is missing.
 */
export const MISS_REASONS: ImportResolver = (specifier) => {
	switch (specifier) {
		case "./big.css":
			return { reason: "too-large", path: "/p/big.css", bytes: 6_291_456 };
		case "./locked.css":
			return { reason: "unreadable", path: "/p/locked.css", message: "EACCES: permission denied" };
		case "@/gone.css":
			return { reason: "alias", matches: [DECLARED_ALIAS] };
		case "./a.css":
			return { path: "/p/a.css", content: ".a {}" };
		default:
			return { reason: "missing" };
	}
};

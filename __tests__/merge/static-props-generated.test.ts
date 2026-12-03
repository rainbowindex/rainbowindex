/**
 * `src/merge/static-props.generated.ts` is generated: `scripts/generate-claims.mjs`
 * resolves every static through the resolvers, and `__tests__/generated.test.ts`
 * fails when the checked-in file is not what it produces. Whether each row is
 * the set its class emits is the sweep in merge-parity-props.test.ts.
 *
 * What is left to hold, read from the engine independently of the generator:
 * every name the parser keeps whole has a row unless its root claims it, and
 * the generated NAMES_WITH_NO_NEGATIVE names value forms whose `-` spelling
 * really does compile to nothing.
 */

import { describe, expect, test } from "vitest";
import { BUILTIN_STATIC_PROPS, NAMES_WITH_NO_NEGATIVE } from "../../src/merge/claim-tables.js";
import { wholeNamesOf } from "../../src/utilities/roots/index.js";
import { STATIC_CLASS_NAMES } from "../../src/utilities/statics.js";
import { acceptsNegative } from "../../src/vocabulary/roots.js";
import { claimsFor } from "../helpers/merge.js";
import { resolveClass } from "../helpers/resolve.js";

const claims = claimsFor();

/** Whether `name` compiles to at least one declaration under the shipped defaults. */
const emits = (name: string): boolean => resolveClass(name).order.length > 0;

describe("src/merge/static-props.generated.ts", () => {
	test("holds a row for every static, and every whole name a resolver answers", () => {
		// A whole name never reaches a root in the engine (utilities/parser.ts), so
		// a row is the claim it has: `ri()` used to read some of them through their
		// prefix, which was right only while the prefix happened to claim the same.
		const missing = [...STATIC_CLASS_NAMES, ...wholeNamesOf("whole")].filter(
			(name) => BUILTIN_STATIC_PROPS[name] === undefined && emits(name),
		);
		expect(missing).toEqual([]);
	});

	test("holds no row for a sizing name the parser keeps whole: its root claims it", () => {
		// The rows' `wholeByRoot` names are answered by the sizing ladder, and
		// their root's claim is theirs, which merge-parity-props walks.
		const overlap = wholeNamesOf("wholeByRoot").filter(
			(name) => BUILTIN_STATIC_PROPS[name] !== undefined,
		);
		expect(overlap).toEqual([]);
	});

	test("NAMES_WITH_NO_NEGATIVE names value forms whose `-` spelling compiles to nothing", () => {
		const wrong: string[] = [];
		for (const name of NAMES_WITH_NO_NEGATIVE) {
			// The root has to negate — otherwise the sign table already refuses the
			// class and the row is dead weight — while the value form must not.
			if (!acceptsNegative(name)) wrong.push(`${name}: its root does not negate`);
			if (!emits(name)) wrong.push(`${name}: the positive form emits nothing either`);
			if (emits(`-${name}`)) wrong.push(`-${name}: it does emit`);
			if (claims(`-${name}`).length > 0) wrong.push(`-${name}: it still claims`);
		}
		expect(wrong).toEqual([]);
		expect(NAMES_WITH_NO_NEGATIVE.size).toBeGreaterThan(20);
	});
});

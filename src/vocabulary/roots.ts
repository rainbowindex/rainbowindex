/**
 * The root vocabulary: every name a value can follow, and where a root ends
 * inside a class.
 *
 * A root is the part of a functional class before its value — `p` in `p-4`,
 * `border-t` in `border-t-2`, `mask-t-from` in `mask-t-from-50%`. Three readers
 * need the same answer, and all three read it here:
 *
 * - the parser, which splits `border-t-2` into a utility and a value;
 * - the engine's dispatch, which runs the resolvers registered for the root
 *   (utilities/roots/);
 * - `ri()`, which claims the properties the root's resolver emits
 *   (merge/resolve.ts).
 *
 * The registration rows are the one list: a root is a name a row registers, so
 * the parser never splits a class (`border-t-2`, `mask-t-from-50%`) at a
 * shorter root than the dispatch resolves it by, and every root is offered by
 * completions and checked by the claim parity walk. root-names.generated.ts is
 * generated from the rows (`pnpm gen roots`), because this module may import
 * nothing of the utility layer.
 *
 * A whole static name (`flex-row`, `items-center`) has no root: it is looked up
 * whole. The two statics-only roots, `stroke-cap` and `stroke-join`, are rows
 * only so their names are looked up before the `stroke` colour reads them.
 *
 * Browser-safe, importing nothing but the character codes (`src/chars.ts`),
 * the word-table helper (`src/text.ts`) and the generated names: `ri()` ships
 * to the browser and reads this.
 */

import { CC_HYPHEN, CC_SLASH } from "../chars.js";
import { wordList } from "../text.js";
import {
	BARE_MODIFIER_ROOT_NAMES,
	BORDER_SIDE_ROOT_NAMES,
	COLOR_ROOT_NAMES,
	MASK_STOP_ROOT_NAMES,
	NEGATIVE_ROOT_NAMES,
	ROOT_NAMES,
	VALUE_MODIFIER_ROOT_NAMES,
} from "./root-names.generated.js";

/** Every root, in registration order (utilities/roots/index.ts). */
export const ROOTS: readonly string[] = Object.freeze(wordList(ROOT_NAMES));

/** The border's side roots, which `ri()` reads as a width or a colour. */
export const BORDER_SIDE_ROOTS: readonly string[] = Object.freeze(wordList(BORDER_SIDE_ROOT_NAMES));

/** The mask stop roots, which `ri()` reads as a position or a colour. */
export const MASK_STOP_ROOTS: readonly string[] = Object.freeze(wordList(MASK_STOP_ROOT_NAMES));

/**
 * What the rows say each root takes (utilities/roots/types.ts, `RowValues`),
 * generated beside the root list: a leading `-`, a `/modifier` with no value in
 * front of it, a `/modifier` of its own past a value, a `color` hint. Each set
 * is read by both layers that cut a class — the dispatch and `ri()` — so
 * neither can admit a spelling the other refuses.
 */
const NEGATIVE_ROOTS: ReadonlySet<string> = new Set(wordList(NEGATIVE_ROOT_NAMES));
const BARE_MODIFIER_ROOTS: ReadonlySet<string> = new Set(wordList(BARE_MODIFIER_ROOT_NAMES));
const VALUE_MODIFIER_ROOTS: ReadonlySet<string> = new Set(wordList(VALUE_MODIFIER_ROOT_NAMES));
const COLOR_ROOTS: ReadonlySet<string> = new Set(wordList(COLOR_ROOT_NAMES));

/** Whether `<root>/<modifier>`, with no value between them, is a class. */
export function acceptsBareModifier(root: string): boolean {
	return BARE_MODIFIER_ROOTS.has(root);
}

/** Whether `<root>-<value>/<modifier>` reads the modifier as something other
 *  than the alpha of a color. */
export function acceptsValueModifier(root: string): boolean {
	return VALUE_MODIFIER_ROOTS.has(root);
}

/**
 * Whether a value hinted `hint` (vocabulary/arbitrary.ts, `headOf`) asks
 * for a reading `root` has. A `color` hint forces the colour reading, so a root
 * that reads no colour refuses it: neither `p-[color:var(--x)]` nor
 * `rounded-[color:var(--x)]` is a class, so the hint never writes a colour into
 * `padding`.
 *
 * Every other hint is taken off and the value read as the root's own, whether
 * or not the root has a reading of that type: `p-[angle:3deg]` writes
 * `padding: 3deg`, as Tailwind does. Decided, so a class compiles as it does
 * there: refusing those would take a list of the CSS types each row reads.
 */
export function takesHint(root: string, hint: string | null): boolean {
	return hint !== "color" || COLOR_ROOTS.has(root);
}

/**
 * A class name up to where its first segment ends: `inset` for
 * `inset-shadow-sm`, `shadow` for both `shadow-md` and `shadow/20`. A root ends
 * at the end of the name, at the `-` before a value, or at the `/` before a
 * modifier.
 */
export function firstSegment(name: string): string {
	const dash = name.indexOf("-");
	const slash = name.indexOf("/");
	const cut = dash === -1 ? slash : slash === -1 ? dash : Math.min(dash, slash);
	return cut === -1 ? name : name.slice(0, cut);
}

/** Every root grouped by first segment, longest first. */
const ROOTS_BY_FIRST_SEGMENT: ReadonlyMap<string, readonly string[]> = (() => {
	const groups = new Map<string, string[]>();
	for (const root of ROOTS) {
		const segment = firstSegment(root);
		const group = groups.get(segment);
		if (group) group.push(root);
		else groups.set(segment, [root]);
	}
	for (const group of groups.values()) group.sort((a, b) => b.length - a.length);
	return groups;
})();

/** Where a root can end: at the end of the name, at a `-`, or at a `/`. */
const ANY_END = (next: number) => Number.isNaN(next) || next === CC_HYPHEN || next === CC_SLASH;
/** Where a root ends before a value: at a `-`. */
const BEFORE_VALUE = (next: number) => next === CC_HYPHEN;

/**
 * The longest root `name` begins with, or null. By default the root must end
 * where a root can: at the end of the name, at a `-`, or at a `/`. A root
 * followed by a `/` owns the name whether or not it takes one — `gap-x/20` is the
 * `gap-x` root with no value — so the caller asks {@link acceptsBareModifier}
 * what the `/` form means. The parser asks for the longest root a value follows,
 * `beforeValue`, which is how it splits `mask-linear-from` into `mask-linear`
 * and `from`.
 *
 * `name` is the class without variants, `!` or leading `-`.
 */
export function longestRoot(name: string, beforeValue = false): string | null {
	const candidates = ROOTS_BY_FIRST_SEGMENT.get(firstSegment(name));
	if (candidates === undefined) return null;
	const ends = beforeValue ? BEFORE_VALUE : ANY_END;
	for (const root of candidates) {
		if (name.startsWith(root) && ends(name.charCodeAt(root.length))) return root;
	}
	return null;
}

/**
 * The value that follows `root` in `name`: `2` in `border-t-2`, `""` for the
 * bare root, and the whole `/…` tail for a modifier with no value in front of
 * it (`/20` in `shadow/20`).
 */
export function valueAfter(name: string, root: string): string {
	if (name.length === root.length) return "";
	return name.charCodeAt(root.length) === CC_HYPHEN
		? name.slice(root.length + 1)
		: name.slice(root.length);
}

/** Whether a leading `-` can negate this root's values. */
export function negates(root: string): boolean {
	return NEGATIVE_ROOTS.has(root);
}

/**
 * Whether a class name, written with a leading `-`, can mean anything: its root
 * negates. `name` is the class without variants, `!` or the `-`.
 */
export function acceptsNegative(name: string): boolean {
	const root = longestRoot(name);
	return root !== null && negates(root);
}

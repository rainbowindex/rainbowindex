// ---------------------------------------------------------------------------
// Helper collectors — class lists passed to a function
// ---------------------------------------------------------------------------
// `cn()` and its kind take class lists as arguments, `cva()`/`tv()`/`recipe()`
// take a config whose values are class lists and whose keys are not, and
// `classMap()` takes an object whose keys are the classes. Each family is one
// {@link SiteKind} (sites.ts): the pattern its calls are found by, in the
// file's one walk of its class-list sites (class-extraction.ts), and how one
// call's argument text is read — handed to the expression reader, or, for a
// config, read entry by entry so each value goes where its path says. A call is
// one where the file's regions say code is (sites.ts' `siteAt`): `cn(` in a
// comment or a sentence calls nothing.

import { CC_BRACE_OPEN } from "../chars.js";
import { collectClassishExpression, collectExpression, type ValueVisitor } from "./expression.js";
import {
	CLASS_HELPER_NAMES,
	CLASS_MAP_HELPER_NAMES,
	VARIANT_HELPER_NAMES,
} from "./helper-names.js";
import type { ScriptText } from "../js/cursor.js";
import { findMatchingBracket, splitTopLevelArgs, trimmedRange } from "../js/scan.js";
import { type ObjectEntry, readObjectLiteral } from "../js/object-literal.js";
import { type CallSpan, type SiteKind, type SiteReading, siteAt } from "./sites.js";
import { type CandidateSink, type ClassContextOrigin, openSite } from "./sinks.js";

/** A call of one of `names`, up to its `(`. */
function callOf(names: readonly string[]): RegExp {
	return new RegExp(`\\b(?:${names.join("|")})\\s*\\(`, "g");
}

/**
 * How one call's arguments are read: `name` the helper, `[start, end)` its
 * argument list, and `written` whether the call is in code or only spelled, in
 * a comment or prose, whose parentheses have to close there too.
 */
type CallRead = (
	reading: SiteReading,
	name: string,
	start: number,
	end: number,
	written: boolean,
) => void;

/**
 * Read the call `match` found when its parentheses close, its arguments by
 * `read`, and answer its argument span, or null when they do not.
 */
function readCall(reading: SiteReading, read: CallRead, match: RegExpExecArray): CallSpan | null {
	const { source, regions, jsx } = reading;
	const at = siteAt(regions, match.index);
	// The pattern ends in `(`, so the opener is the last char of the match.
	const openIndex = match.index + match[0].length - 1;
	const end = findMatchingBracket(source, openIndex, Math.min(at.to, source.length), jsx);
	if (end === -1) return null;
	read(reading, match[0].slice(0, -1).trim(), openIndex + 1, end, at.written);
	return [openIndex + 1, end];
}

/**
 * A family of calls as a site, found by `re`, its arguments read by `read`. A
 * call of the family inside another's arguments is that call's to read, so the
 * family's next site starts past the call.
 */
function callSite(re: RegExp, read: CallRead): SiteKind {
	return {
		re,
		read: (reading, match) => {
			const span = readCall(reading, read, match);
			return span === null ? undefined : span[1] + 1;
		},
	};
}

/**
 * A family of helper calls as a site: a call site whose arguments' reader owns
 * the `className:` keys in them, so the reading's {@link SiteReading.callReach}
 * moves past each call it reads.
 */
function helperSite(re: RegExp, read: CallRead): SiteKind {
	const call = callSite(re, read);
	return {
		re,
		read: (reading, match) => {
			const next = call.read(reading, match);
			if (next !== undefined) reading.callReach = Math.max(reading.callReach, next - 1);
			return next;
		},
	};
}

/**
 * The calls whose arguments `visitor` reads, as a context of `origin` under
 * the helper that took them. A call a comment or a sentence spells is read as
 * prose, quietly: its literals are expressions no editor diagnostic acts on.
 */
function argumentsOf(
	origin: ClassContextOrigin,
	visitor: ValueVisitor = collectClassishExpression,
): CallRead {
	return (reading, name, start, end, written) => {
		const args = trimmedRange(reading.source, start, end);
		if (!args) return;
		visitor(openSite(reading.sink, written, start, end, origin, name), reading, args[0], args[1]);
	};
}

/**
 * Whether an index lies inside one of `spans`, which are ascending by start
 * and may nest. Asked in ascending order, as a regex drive or a source walk
 * asks, so the spans are walked once.
 */
export function insideSpans(spans: readonly CallSpan[]): (index: number) => boolean {
	let next = 0;
	let reach = -1;
	return (index) => {
		while (next < spans.length && spans[next][0] <= index) {
			reach = Math.max(reach, spans[next][1]);
			next++;
		}
		return index < reach;
	};
}

// ---------------------------------------------------------------------------
// Variant configs
// ---------------------------------------------------------------------------
// A config's shape says what each entry is. Its class lists: `base`, `class`,
// `className`; every `variants.<group>.<value>` and `slots.<slot>`; the `class`
// or `className` of a `compoundVariants` or `compoundSlots` entry. A class list
// that is an object literal is tv's slot map — `{ base: "p-2", icon: "size-4" }`
// — whose values are class lists and whose keys are slot names. Everything else
// is structure: every key, and all of `defaultVariants`. The config is read here
// and nowhere else, so structure is never a class: the whole-file scan reads
// around it (class-extraction.ts). A config a comment spells is no config, and
// its keys are words like the comment's others.

/**
 * What an entry at `path` holds: a class list ("class"), a container to descend
 * into ("container"), or nothing to read ("ignore").
 */
type Route = "class" | "container" | "ignore";

/** The route of every entry under one top-level config key, by its path. */
type Router = (path: readonly string[]) => Route;

/** Class-list keys at the top of a config, and inside a compound entry. */
const CLASS_VALUE_KEYS: ReadonlySet<string> = new Set(["base", "class", "className"]);

/** A top-level class list: `base`, `class`, `className`. */
const classList: Router = (path) => (path.length === 1 ? "class" : "ignore");

/**
 * A `compoundVariants`/`compoundSlots` entry: its `class`/`className` is a
 * class list, and the values that pick variants are nothing to read — they
 * name variants a `variants` key already made structural.
 */
const compoundEntries: Router = (path) => {
	if (path.length === 1) return "container";
	if (path[1] !== "[]" || !CLASS_VALUE_KEYS.has(path[2])) return "ignore";
	return path.length <= 4 ? "class" : "ignore";
};

/** The keys a variant config is made of, each with the route of what is under it. */
const CONFIG_ROUTES: ReadonlyMap<string, Router> = new Map<string, Router>([
	["base", classList],
	["class", classList],
	["className", classList],
	// `variants.group.value` is a class list — or a slot map, whose entries are
	// class lists one level down.
	["variants", (path) => (path.length <= 2 ? "container" : path.length <= 4 ? "class" : "ignore")],
	["slots", (path) => (path.length === 1 ? "container" : path.length === 2 ? "class" : "ignore")],
	["compoundVariants", compoundEntries],
	["compoundSlots", compoundEntries],
]);

function routeOf(path: readonly string[]): Route {
	return CONFIG_ROUTES.get(path[0])?.(path) ?? "ignore";
}

/** Read the config object `text.source[from, to)`: its class lists go to `classes`. */
function readVariantConfig(
	classes: CandidateSink,
	text: ScriptText,
	from: number,
	to: number,
): void {
	const { source } = text;
	readObjectLiteral(text, from, to, (entry: ObjectEntry) => {
		switch (routeOf(entry.path)) {
			case "container":
				return true;
			case "class":
				// A slot map: descend, and read each slot's class list in turn.
				if (source.charCodeAt(entry.valueStart) === CC_BRACE_OPEN) return true;
				collectClassishExpression(classes, text, entry.valueStart, entry.valueEnd);
				return false;
			default:
				return false;
		}
	});
}

/**
 * A variant-helper call: its arguments as one helper context, its leading base
 * classes as a class list, and its config read by path, the config's span kept
 * for the whole-file scan to read around. A call a comment spells is read as
 * prose, config and all.
 */
const variantConfig: CallRead = (reading, name, start, end, written) => {
	const { sink, source, configs, jsx } = reading;
	const reader = openSite(sink, written, start, end, "helper", name);
	if (!written) {
		collectClassishExpression(reader, reading, start, end);
		return;
	}
	const args = splitTopLevelArgs(source, start, end, jsx);
	// tv() takes its config object as the FIRST argument; cva() takes base
	// classes first and the config second. A leading `{` (splitTopLevelArgs
	// trims) is what tells the two shapes apart.
	const opensObject = (arg: { start: number } | undefined) =>
		arg !== undefined && source.charCodeAt(arg.start) === CC_BRACE_OPEN;
	const first = args[0];
	const config = opensObject(first) ? first : args[1];
	if (first !== undefined && first !== config) {
		collectClassishExpression(reader, reading, first.start, first.end);
	}
	if (opensObject(config)) {
		readVariantConfig(reader, reading, config.start, config.end);
		configs.push([config.start, config.end]);
	}
};

/**
 * Every family of helper call, read as the helper it is: `cn()` and its kind
 * for class lists, `cva()`/`tv()`/`recipe()` for a config whose keys are not
 * classes, `classMap()` for an object whose keys are. Read in every file type
 * that holds script. Each name list is constant, so each pattern compiles once.
 */
export const HELPER_SITES: readonly SiteKind[] = [
	helperSite(callOf(CLASS_HELPER_NAMES), argumentsOf("helper")),
	helperSite(callOf(VARIANT_HELPER_NAMES), variantConfig),
	helperSite(
		callOf(CLASS_MAP_HELPER_NAMES),
		argumentsOf("helper", (keys, text, from, to) =>
			collectExpression(text, from, to, { values: null, keys }),
		),
	),
];

/** A `safelist()` argument's values, which are classes; its keys name none. */
const safelistValues: ValueVisitor = (values, text, from, to) =>
	collectExpression(text, from, to, { values, keys: null });

/**
 * `safelist(...)` — cross-language protocol for libraries that ship class
 * declarations alongside their bundled code. Read in every file type (the
 * bundled JS in node_modules has no JSX), and only literal-string arguments
 * are extracted, so the scan is fast and predictable. The protocol name is
 * constant, so the pattern compiles once.
 */
export const SAFELIST_SITE: SiteKind = callSite(
	/\bsafelist\s*\(/g,
	argumentsOf("safelist", safelistValues),
);

/**
 * An integration's options, read key by key against a table of fields, each of
 * one type. A host that hands options over as written — Oxlint, a bundler config
 * in plain JavaScript — then meets the refusal a host that checks a schema first
 * would have given, and that schema is made out of the same table
 * ({@link optionSchema}), so the two cannot name different options. Each type
 * parses rather than checks: what an integration reads is the value in its
 * normal form, an alias map's keys already the specifiers they name.
 *
 * An option the integration cannot use stops it where it is made, with RI-0002
 * ({@link optionError}): the lint rules, the bundler plugins and the PostCSS
 * plugin alike. The option they all share, `cwd`, is one row with one meaning
 * ({@link projectRoot}).
 */

import { resolve } from "node:path";
import { type DiagnosticError, stop } from "../diagnostics.js";
import { isJSONObject } from "../jsonc.js";
import { readAliasMap } from "../project/config.js";

/** What a row's `read` answers for a value its type cannot take. */
const REFUSED = Symbol("refused");

/** One option type: its JSON schema, how a refusal names it, and its parser. */
interface OptionRow<T> {
	readonly schema: Readonly<Record<string, unknown>>;
	readonly described: string;
	/**
	 * The value a field of this type holds, read out of what was written: the
	 * value itself, or a normal form of it, so a consumer reads it as it is;
	 * {@link REFUSED} when it is not one.
	 */
	readonly read: (value: unknown) => T | typeof REFUSED;
}

/**
 * An alias map as `rainbowindex.json` reads one (project/config.ts), which is
 * what the project model keys on, and with a value that may be absolute, as
 * code writes one. Refused whole when a key names nothing or a value is not a
 * path.
 */
function readAliasOption(value: unknown): Readonly<Record<string, string>> | typeof REFUSED {
	const read = readAliasMap(value, true);
	return "aliases" in read ? read.aliases : REFUSED;
}

/** The types an option field takes, each a parser: what a consumer reads is what it returns. */
const OPTION_TYPES = {
	string: {
		schema: { type: "string" },
		described: "a string",
		read: (value): string | typeof REFUSED => (typeof value === "string" ? value : REFUSED),
	} satisfies OptionRow<string>,
	"string[]": {
		schema: { type: "array", items: { type: "string" } },
		described: "an array of strings",
		read: (value): string[] | typeof REFUSED =>
			Array.isArray(value) && value.every((name) => typeof name === "string") ? value : REFUSED,
	} satisfies OptionRow<string[]>,
	boolean: {
		schema: { type: "boolean" },
		described: "true or false",
		read: (value): boolean | typeof REFUSED => (typeof value === "boolean" ? value : REFUSED),
	} satisfies OptionRow<boolean>,
	/** The project's folder, as {@link projectRoot} reads it. */
	"project folder": {
		schema: { type: "string" },
		described: "a path",
		read: (value): string | typeof REFUSED =>
			typeof value === "string" && !value.includes("\0") ? value : REFUSED,
	} satisfies OptionRow<string>,
	"alias map": {
		schema: { type: "object", additionalProperties: { type: "string" } },
		described:
			'an object of aliases, where a key names a specifier, with no "*", and a value is a path',
		read: readAliasOption,
	} satisfies OptionRow<Readonly<Record<string, string>>>,
};

/** An option field's type: a row of {@link OPTION_TYPES}. */
export type OptionType = keyof typeof OPTION_TYPES;

/** What a row of {@link OPTION_TYPES} reads a value as. */
type Parsed<T extends OptionType> = Exclude<
	ReturnType<(typeof OPTION_TYPES)[T]["read"]>,
	typeof REFUSED
>;

/** The rows whose values a field holding a `V` can take. */
type RowsFor<V> = { [T in OptionType]: Parsed<T> extends V ? T : never }[OptionType];

/** A table of `O`'s fields: every option named, each a row that gives it a value of its own type. */
export type OptionFields<O extends object> = {
	readonly [K in keyof O]-?: RowsFor<NonNullable<O[K]>>;
};

/**
 * The `schema` a host that checks one reads for an option object of `fields`:
 * made from the same table {@link readIntegrationOptions} reads with, so the two
 * cannot name different options.
 */
export function optionSchema<O extends object>(fields: OptionFields<O>): readonly unknown[] {
	const types = fields as Readonly<Record<string, OptionType>>;
	return [
		{
			type: "object",
			properties: Object.fromEntries(
				Object.entries(types).map(([key, type]) => [key, OPTION_TYPES[type].schema]),
			),
			additionalProperties: false,
		},
	];
}

/** RI-0002, for an option an integration cannot use: thrown where the integration is made. */
function optionError(text: string): DiagnosticError {
	return stop("RI-0002", text);
}

/**
 * `value`, an integration's option object, read against `fields`: every key it
 * holds is one the table names, holding a value of that field's type, read as
 * that type reads it — or RI-0002, naming the key. `undefined` is no options. `what` is what a
 * refusal calls one option: `rainbowindex rule option`.
 */
export function readIntegrationOptions<O extends object>(
	value: unknown,
	fields: OptionFields<O>,
	what: string,
): Partial<O> {
	if (value === undefined) return {};
	const named = Object.keys(fields).join(", ");
	if (!isJSONObject(value)) throw optionError(`The ${what} must be an object with ${named}.`);
	const options: Record<string, unknown> = {};
	for (const [key, held] of Object.entries(value)) {
		if (held === undefined) continue;
		if (!Object.hasOwn(fields, key)) {
			throw optionError(`"${key}" isn't a ${what}. The options are ${named}.`);
		}
		const type: OptionRow<unknown> =
			OPTION_TYPES[(fields as Readonly<Record<string, OptionType>>)[key]];
		const read = type.read(held);
		if (read === REFUSED) throw optionError(`The ${what} "${key}" must be ${type.described}.`);
		options[key] = read;
	}
	return options as Partial<O>;
}

/**
 * The project folder a `cwd` option names, absolute: read from the directory the
 * host runs in, or `fallback` — the host's own folder, the process's unless it
 * says otherwise — when the option names none, an empty one included. Each host
 * asks when it binds its project: the PostCSS plugin per pass, a bundler plugin
 * when it is made, a lint rule per file it lints.
 */
export function projectRoot(cwd: string | undefined, fallback: string = process.cwd()): string {
	return resolve(cwd || fallback);
}

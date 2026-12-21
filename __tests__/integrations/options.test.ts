/**
 * The options an integration is made with, read one way for all of them
 * (integrations/options.ts): a table of fields, each a type that parses, and
 * RI-0002 where the integration is made for a key the table does not name or a
 * value its type cannot take. A host that hands options over as written — a
 * bundler config in plain JavaScript, Oxlint — meets the same sentence from
 * every integration, so the refusals are one table here. What an integration
 * does with an option it takes is its own suite's: postcss-plugin, unplugin,
 * lint-rules.
 */

import { describe, expect, it } from "vitest";
import { noUnknownClassRule } from "../../src/integrations/lint/rules.js";
import { type OptionFields, readIntegrationOptions } from "../../src/integrations/options.js";
import rainbowindex, { type RainbowIndexOptions } from "../../src/integrations/postcss/index.js";
import {
	type RainbowIndexUnpluginOptions,
	unpluginFactory,
} from "../../src/integrations/unplugin.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { rows } from "../helpers/kit/rows.js";
import { testProject } from "../helpers/fs/test-project.js";

describe("an option table", () => {
	it("ties each option to a row of its own type", () => {
		const fields: OptionFields<{ a?: readonly string[]; b?: string }> = {
			a: "string[]",
			// @ts-expect-error — a string option cannot take the row of a list
			b: "string[]",
		};
		expect(readIntegrationOptions({ a: ["x"] }, fields, "test option")).toEqual({ a: ["x"] });
	});

	it("reads an alias map with each key as the specifier it names, the first of two winning", () => {
		// Parsed, not only checked: a consumer reads the keys as the project model
		// keys them, with no second pass of its own.
		const fields: OptionFields<{ aliases?: Readonly<Record<string, string>> }> = {
			aliases: "alias map",
		};
		const given = { aliases: { "~/": "./first", "~": "./second", "@": "./src" } };
		expect(readIntegrationOptions(given, fields, "test option")).toEqual({
			aliases: { "~": "./first", "@": "./src" },
		});
	});
});

/** One integration, as its options reach it. */
interface Integration {
	/** The integration made with `options`, unchecked by any type, as a JavaScript config hands them over. */
	readonly make: (options: unknown) => unknown;
	/** What its refusal calls one option. */
	readonly what: string;
	/** The options it takes, as its refusal lists them. */
	readonly named: string;
}

/** The folder a lint rule lints in: a refused option stops it before it reads anything there. */
const linted = testProject();
const sourceCode = { getText: () => "", getLocFromIndex: () => ({ line: 1, column: 0 }) };

const INTEGRATIONS: Record<string, Integration> = {
	"the PostCSS plugin": {
		make: (options) => rainbowindex(options as RainbowIndexOptions),
		what: "rainbowindex PostCSS plugin option",
		named: "sources, cwd, aliases",
	},
	"the bundler plugin": {
		make: (options) =>
			unpluginFactory(options as RainbowIndexUnpluginOptions, {
				framework: "esbuild",
				versions: {},
			}),
		what: "rainbowindex bundler plugin option",
		named: "cwd",
	},
	"a lint rule": {
		make: (option) =>
			noUnknownClassRule.create({
				report() {},
				sourceCode,
				filename: "a.tsx",
				options: [option],
				cwd: linted,
			}),
		what: "rainbowindex rule option",
		named: "css, cwd, ignore",
	},
};

describe.each(Object.entries(INTEGRATIONS))(
	"%s refuses an option it cannot use",
	(_name, { make, what, named }) => {
		rows<readonly [options: unknown, sentence: string]>(
			{
				// `root` is the bundler plugin's earlier name for `cwd`.
				"a key it does not name": [
					{ root: linted },
					`"root" isn't a ${what}. The options are ${named}.`,
				],
				"a cwd that is not a path": [{ cwd: 42 }, `The ${what} "cwd" must be a path.`],
				"options that are not an object": [
					["index.css"],
					`The ${what} must be an object with ${named}.`,
				],
			},
			(_case, [options, sentence]) => {
				expect(() => make(options)).toThrow(throwsDiagnostic("RI-0002", sentence));
			},
		);
	},
);

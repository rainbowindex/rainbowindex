/**
 * The PostCSS plugin, given how it reads a project: what `Once` does with a
 * stylesheet. Who hands it that reading is its caller's: the public plugin
 * (index.ts) reads the disk through Node's resolver, and the Vite plugin reads
 * every `@import` as Vite does (integrations/vite.ts).
 */

import postcss, { type AtRule, type Plugin, type Result, type Root } from "postcss";
import {
	compileReferencingStylesheet,
	type ReferencingCompilation,
} from "../../compile/reference.js";
import { compileScannedProject, type EntryCompilation } from "../../compile/scan.js";
import { inputTooLarge, MAX_DIRECTIVE_INPUT_SIZE } from "../../directives/extract.js";
import { type Diagnostic, DiagnosticError, diagnostic, type RiCode } from "../../diagnostics.js";
import { errorMessage } from "../../io.js";
import { type ProjectReading, restsOn } from "../../project/project.js";
import { compileCSSFunctions, hasCSSFunctions } from "../../theme/functions.js";
import type { ResolvedTheme } from "../../theme/resolved-theme.js";
import type { Report } from "../../report.js";
import { processApply } from "./apply.js";
import { decideCompile, inputOf, passOf } from "./decide.js";
import { inlinedTreeOf, prependGenerated, stripRIDirectiveNodes } from "./tree.js";
import { SLOT_DIRECTIVE } from "../../directives/names.js";

/** RI-1037's one text: every standalone `@slot` is the same mistake. */
const STANDALONE_SLOT = diagnostic(
	"RI-1037",
	'@slot is only valid inside @custom (e.g. `@custom hocus { &:hover { @slot; } }`). To style a slotted element directly, write `[data-slot="name"] { … }`.',
);

/**
 * `@slot` is only meaningful inside a `@custom` variant body, where it marks the
 * applied-rule insertion point and is consumed during directive parsing — its
 * `@custom` parent is stripped from the AST (stripRIDirectiveNodes) before this
 * runs, so a nested `@slot;` never reaches this walk. Any `@slot` that survives is
 * therefore a standalone misuse: report RI-1037 and drop it so it cannot leak into
 * the output as an invalid at-rule. Answers the first one, by its code, which is
 * where the warning points: every `@slot` is the one text, which a sink keeps once.
 */
function removeStandaloneSlots(root: Root, report: Report): WarningNodes {
	let first: AtRule | undefined;
	root.walkAtRules(SLOT_DIRECTIVE, (atRule: AtRule) => {
		first ??= atRule;
		atRule.remove();
	});
	if (first === undefined) return new Map();
	report.report(STANDALONE_SLOT);
	return new Map([[STANDALONE_SLOT.code, first]]);
}

/**
 * Compile the CSS functions in the user's own CSS: declaration values, and
 * at-rule preludes, where `--theme(--breakpoint-md inline)` writes a value a
 * media query cannot read from a variable. The text surfaces compile the
 * whole user stylesheet, preludes included, so this has to as well. Generated
 * CSS arrives compiled.
 */
function processCSSFunctions(root: Root, theme: ResolvedTheme, report: Report): void {
	root.walk((node) => {
		if (node.type === "decl") {
			if (hasCSSFunctions(node.value)) node.value = compileCSSFunctions(node.value, theme, report);
		} else if (node.type === "atrule") {
			// An at-rule built in code, as `@apply`'s `@starting-style` wrapper
			// is, can carry no params at all, whatever the typings say.
			if (node.params && hasCSSFunctions(node.params)) {
				node.params = compileCSSFunctions(node.params, theme, report);
			}
		}
	});
}

/** What a pass compiled: the project's entry, or a stylesheet referencing it. */
type Compilation = EntryCompilation | ReferencingCompilation;

/**
 * The generated stylesheet into the tree, and the directives out of it, once
 * `compiled` is in hand: the user's own nodes are rewritten in place — `@slot`
 * reported, `@apply` expanded, the CSS functions compiled — and what the
 * compile generated is prepended after the preamble: the entry's sections, or
 * the tokens a referencing stylesheet reads ahead of its rules. Answers the nodes
 * its warnings point at: the first standalone `@slot`.
 */
function transformTree(
	root: Root,
	compiled: Compilation,
	from: string,
	report: Report,
): WarningNodes {
	// User nodes stay in the AST; the entry's sections are generated-only
	// (user CSS is carried separately in compiled.userCSS).
	stripRIDirectiveNodes(root);

	// The @slot/@apply/CSS-function walks run BEFORE the generated
	// sections are prepended: generated CSS can never contain @slot or
	// @apply (custom-utility @apply bodies are pre-expanded at
	// generation time), and the engine compiles the CSS functions in
	// what it generates, so walking only the user AST skips full
	// traversals of the largest subtree. Rules expandApply appends at
	// the document root land after user CSS either way, so prepending
	// afterwards yields the identical final order.
	const { theme } = compiled;
	const nodes = removeStandaloneSlots(root, report);
	// An entry's compile resolved its `@apply`s and said what they raised.
	processApply(root, theme, report, { cssPath: from, resolved: compiled.kind === "entry" });
	processCSSFunctions(root, theme, report);

	if (compiled.kind === "entry") {
		const { sections } = compiled.compiled;
		if (sections.length > 0) {
			prependGenerated(root, postcss.parse(sections.join("\n\n"), { from }));
		}
		return nodes;
	}
	// The tokens a referencing stylesheet's own rules read, which is the
	// one thing it emits besides those rules: the entry's `:root` carries
	// only what the entry itself used, so a token only this file applies
	// is declared nowhere. Asked after `@apply` and the CSS functions have
	// run, because they are what write the `var()`s.
	const tokens = compiled.tokens(root.toString());
	if (tokens !== null) prependGenerated(root, postcss.parse(tokens, { from }));
	return nodes;
}

/**
 * The nodes a pass found its diagnostics at, by code: where PostCSS points a
 * warning. Only a diagnostic this plugin raised about a node it holds has one —
 * RI-1037, at the first standalone `@slot` — so the rest are said about the file.
 */
type WarningNodes = ReadonlyMap<RiCode, AtRule>;

/**
 * Hand PostCSS what a pass has to say, in order: each diagnostic's message as a
 * warning, at its node when the pass holds one for its code.
 */
function warn(result: Result, found: Iterable<Diagnostic>, nodes: WarningNodes = new Map()): void {
	for (const { code, message } of found) {
		const node = nodes.get(code);
		result.warn(message, node === undefined ? undefined : { node });
	}
}

/**
 * What a thrown value says about where it failed, read without trusting its
 * class: a PostCSS `CssSyntaxError` carries a line and a column, and one from
 * another copy of PostCSS is not an instance of this one's.
 */
function failureDetails(err: unknown): { location: string; syntax: boolean } {
	if (typeof err !== "object" || err === null) return { location: "", syntax: false };
	const line = "line" in err && typeof err.line === "number" ? err.line : null;
	const column = "column" in err && typeof err.column === "number" ? err.column : null;
	const location = line === null ? "" : `:${line}${column === null ? "" : `:${column}`}`;
	const syntax = "name" in err && err.name === "CssSyntaxError";
	return { location, syntax };
}

/**
 * A failure of the pass as the plugin throws it: a {@link DiagnosticError} as
 * it is, anything else wrapped as RI-0001 with the file and, for a syntax
 * error, the line and column PostCSS reports, so the author sees where the
 * parse failed instead of a generic "failed: …" line. The original is kept as
 * `cause`.
 */
function pluginError(err: unknown, root: Root): Error {
	if (err instanceof DiagnosticError) return err;
	const message = errorMessage(err);
	const { location, syntax } = failureDetails(err);
	const hint = syntax
		? " (CSS syntax error: check the CSS input near the location above)"
		: /glob|pattern/i.test(message)
			? " (glob or source error: check your @source patterns and the cwd passed to the plugin)"
			: "";
	return new DiagnosticError(
		diagnostic(
			"RI-0001",
			`rainbowindex PostCSS plugin failed at ${inputOf(root).label}${location}: ${message}${hint}`,
		),
		{ cause: err },
	);
}

/**
 * The plugin, reading a project through what `readingOf` answers, asked once per
 * pass. `sources` are the patterns it scans beside the project's own.
 *
 * Every decision this plugin makes about a stylesheet reads its `@import`s — the
 * gate, the kind, the entry lookup, the theme a referencing file expands
 * against, the imports it inlines — and each has to read them the way the
 * bundler did, or the file is judged by a graph the bundler never built: a
 * component importing the entry through a Vite alias, which the Node resolver
 * cannot open, is otherwise judged by the tree Vite made of it, declares a theme,
 * and compiles as a second entry.
 */
export function postcssPlugin(
	readingOf: () => ProjectReading,
	sources?: readonly string[],
): Plugin {
	return {
		postcssPlugin: "rainbowindex",
		async Once(root: Root, { result }: { result: Result }) {
			try {
				const pass = passOf(readingOf());
				const input = inputOf(root);
				if (input.raw.length > MAX_DIRECTIVE_INPUT_SIZE) {
					// Not read past its size, so there is no `ri-disable` to ask.
					warn(result, [inputTooLarge(input.raw.length)]);
					return;
				}
				// The applying imports go into the tree before the decision reads
				// it, so the decision is about the text the compile will read and
				// touches nothing itself. A skipped stylesheet has none to inline:
				// an import that applies classes is activation, so the file
				// importing it reaches ours through it.
				const tree = inlinedTreeOf(root, input, pass.imports);
				const decision = decideCompile(input, tree, pass);
				// What the lookup found about this file, which every surface
				// reports as the lookup gave it, whatever the stylesheet's own
				// comments say: ahead of the compile, which it is not about.
				warn(result, decision.findings);
				if (decision.kind === "skip") return;

				const compiled: Compilation =
					decision.kind === "referencing"
						? compileReferencingStylesheet(pass.sheet(tree.css, input.from), pass.opened().project)
						: await compileScannedProject({
								// The sheet the kind decision read, when it read this text: a pass
								// reads one stylesheet per text (project/read-session.ts).
								sheet: pass.sheet(tree.css, input.from),
								label: input.label,
								cwd: pass.cwd,
								surfacePatterns: sources,
								onInvalidPattern: (err) => diagnostic("RI-1015", err),
							});
				// Everything this compile rests on is a dependency (project/project.ts
				// `restsOn`): the stylesheets inlined above, the ones the theme was read
				// from, even where the `@import` stays for the bundler, and the alias
				// configs the project's imports went through. Without the message, a
				// bundler that compiles that file on its own never recompiles this one
				// when it changes, and the theme goes stale. One file can be both, when
				// another stylesheet imports it too, and is reported once.
				for (const dependency of restsOn(pass.opened().project, [
					...tree.files,
					...compiled.imports,
				])) {
					result.messages.push({
						type: "dependency",
						plugin: "rainbowindex",
						file: dependency,
						parent: input.label,
					});
				}
				// Where the compile's diagnostics are, and where the pass reports
				// what it finds after: deduplicated against the compile's, and
				// silenced by the file's own `ri-disable`.
				const { sink } = compiled;
				const nodes = transformTree(root, compiled, input.label, sink);
				warn(result, sink.diagnostics, nodes);
			} catch (err) {
				throw pluginError(err, root);
			}
		},
	};
}

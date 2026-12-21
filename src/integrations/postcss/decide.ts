/**
 * The PostCSS plugin's decision about a stylesheet: what one pass reads
 * through, what PostCSS handed it, and which compile — if any — that
 * stylesheet asks for. The decision itself reads text and touches no tree
 * ({@link decideCompile}); {@link decided} is the step as the plugin runs it,
 * after its size gate and ahead of the compile: the applying imports inlined
 * into the tree first (tree.ts, which owns the surgery), then the decision.
 */

import type { Root } from "postcss";
import type { Diagnostic } from "../../diagnostics.js";
import { mayHoldImport } from "../../css/imports.js";
import { hasRIActivation } from "../../directives/activation.js";
import { findingsAbout } from "../../project/entry-findings.js";
import { isEntry, scopeOf } from "../../project/entry-kind.js";
import { type AnsweredLookup, answered, entrySheetOf } from "../../project/entry-lookup.js";
import { canonicalPath } from "../../project/node/file-identity.js";
import type { Project, ProjectReading } from "../../project/node/project.js";
import { readSession } from "../../project/read-session.js";
import type { ImportResolver } from "../../project/resolver.js";
import { type Stylesheet, stylesheetOf } from "../../project/stylesheet.js";
import { inlinedTreeOf } from "./tree.js";

/**
 * What one text of a stylesheet reaches: Rainbow Index at all, and whether an
 * `@import` in it named a file that could not be opened.
 *
 * Asked of the text first, and then of the text with its `@import`s inlined,
 * because a stylesheet's Rainbow Index content can arrive entirely through them:
 * `@import "./tokens.css"; @import "./base.css";` names no directive and is the
 * project's entry, as the entry lookup says.
 *
 * The second read is paid only by a file with an `@import` that named nothing of
 * ours, and the sheet keeps it for the kind decision below, which reads the same
 * graph. A file with no `@import` at all is answered by the first scan, which is
 * every stylesheet in a project but a handful. `unread` is only known where the
 * second read ran, and only needed there: a file whose own text is ours is ours
 * whatever it could not read.
 */
function reachOf(sheet: Stylesheet): { ours: boolean; unread: boolean } {
	const { text } = sheet;
	if (hasRIActivation(text)) return { ours: true, unread: false };
	if (!mayHoldImport(text)) return { ours: false, unread: false };
	const { inlined } = sheet;
	return {
		ours: inlined.css !== text && hasRIActivation(inlined.css),
		unread: inlined.unreadImports.length > 0,
	};
}

/**
 * What one pass reads through, opened once per pass over the plugin's
 * reading (project/node/project.ts): the `@import` lookup it follows every import
 * with — the gate, the kind, the entry lookup, the theme a referencing file
 * expands against, the imports it inlines — the project when a step asks
 * about it, and the stylesheets it has read by text. The pass's session
 * (project/read-session.ts) holds what it read, and is dropped with it.
 */
export interface Pass {
	readonly cwd: string;
	/** How the pass follows an `@import`: each specifier from each importer answered once. */
	readonly imports: ImportResolver;
	/**
	 * The project — its entry, and the entry's theme — as the reading holds it
	 * ({@link ProjectReading.project}), opened only by a pass that asks about
	 * it: a plain stylesheet never does. Where the project names an entry every
	 * command stops at (RI-1613, RI-1605), so does the pass.
	 */
	readonly opened: () => OpenedProject;
	/**
	 * `text` as the pass reads it under the identity `path`: one stylesheet for
	 * each path and text, so every question the pass asks of it — what it
	 * reaches, what kind it is, what its own `@import`s could not read, what the
	 * compile inlines — reads its `@import`s once, and only when one asks.
	 */
	readonly sheet: (text: string, path: string | undefined) => Stylesheet;
}

/** The project a pass opened, and its lookup's answer: a lookup that stopped stops the pass. */
export interface OpenedProject {
	readonly project: Project;
	readonly lookup: AnsweredLookup;
}

/**
 * One pass over `reading`'s project, in a session of its own: its `@import`s
 * resolved once each, however many of its steps follow them; its stylesheets
 * read once by text, their `@import`s on first use; and the project opened on
 * the first question about it, and held for the rest of the pass. The entry, as
 * the project read it, is the pass's stylesheet of the entry's text from then
 * on, unless the pass had already read that text itself.
 */
export function passOf(reading: ProjectReading): Pass {
	const session = readSession(reading.imports, stylesheetOf);
	let project: Project | undefined;
	const opened = (): OpenedProject => {
		if (project === undefined) {
			project = reading.project();
			const entry = entrySheetOf(project.lookup);
			if (entry !== null) session.adopt(entry);
		}
		return { project, lookup: answered(project.lookup) };
	};
	return {
		cwd: reading.cwd,
		imports: session.imports,
		opened,
		sheet: (text, path) => session.sheet(text, path),
	};
}

/** The stylesheet PostCSS handed over: its identity and its two texts. */
export interface Input {
	/**
	 * The file, spelled the one way the model compares paths
	 * (project/node/file-identity.ts), or undefined for input from nowhere. This is
	 * one side of the relation the kind decision asks about, and the entry
	 * lookup's answer and the import resolver's are the others. A tree that
	 * reaches here through a symlinked folder, or a component imported as
	 * `../Index.css` on a case-insensitive filesystem, is otherwise a file the
	 * entry cannot recognise as itself or as one of its own — which compiles it
	 * a second time, preflight and `:root` included.
	 */
	readonly from: string | undefined;
	/** The name the diagnostics call the stylesheet, where `from` is undefined too. */
	readonly label: string;
	/** The file's own source, before any bundler inlined its imports. */
	readonly authored: string;
	/**
	 * The tree as handed over, which holds every `@import` a bundler inlined
	 * before this plugin ran — Vite resolves CSS `@import`s before PostCSS
	 * plugins run, so the tree holds imported content the source does not.
	 */
	readonly raw: string;
}

export function inputOf(root: Root): Input {
	const input = root.source?.input;
	const raw = root.toString();
	const from = input?.file === undefined ? undefined : canonicalPath(input.file);
	return {
		from,
		label: from ?? input?.id ?? input?.from ?? "<rainbowindex>",
		authored: input?.css ?? raw,
		raw,
	};
}

/**
 * The tree once the plugin has inlined the applying imports it holds
 * (`inlinedTreeOf`, tree.ts): the text a compile reads, and the files now in
 * it. With nothing inlined the text is the tree as handed over.
 */
export interface InlinedTree {
	readonly css: string;
	readonly files: readonly string[];
}

/**
 * What the pass does with the stylesheet: nothing, for one that reaches nothing
 * of ours, or a compile of the {@link InlinedTree} as the entry, or as a
 * stylesheet referencing it. `findings` is what the entry lookup found about this
 * stylesheet ({@link findingsAt}), for this pass to report and no other; none when
 * there is nothing about it, or the pass never opened the project.
 */
export interface CompileDecision {
	readonly kind: "skip" | "entry" | "referencing";
	readonly findings: readonly Diagnostic[];
}

/** A stylesheet that reaches nothing of ours, decided without the project. */
const SKIP: CompileDecision = Object.freeze({ kind: "skip", findings: [] });

/**
 * What the lookup found about the file at `from` (`findingsAbout`):
 * RI-1620 on the candidate it passed over — the stylesheet an app most likely
 * links, handed back as a referencing stylesheet or not at all while another
 * file is compiled as the entry, so its own pass is where the author reads why
 * — and the rest on the entry, so a build hears each once.
 */
function findingsAt(lookup: AnsweredLookup, from: string | undefined): readonly Diagnostic[] {
	return from === undefined ? [] : findingsAbout(lookup, from);
}

/**
 * Which compile this stylesheet asks for, if any. It reads `input` and `tree`
 * and asks the pass, which reads the project off disk and can stop with RI-1613
 * or RI-1605 ({@link Pass.opened}); the tree it decides about is not touched.
 *
 * Which text it is judged by: its own. The relation the entry model asks
 * about is between the project's files and the `@import`s they are written
 * with, and a bundler that inlined those imports before this plugin ran —
 * Vite, or postcss-import ahead of it — leaves the entry's `@color` sitting in
 * a component's tree, where the component would declare a theme of its own. So
 * the file's own source answers, read through the same inliner and resolver
 * as every other pipeline reads it — under Vite, Vite's own aliases and root
 * (integrations/vite.ts) — and a component that `@import`s the entry is
 * referencing here exactly as it is anywhere else. Only where that source
 * reaches nothing of ours — its imports go through a resolution this plugin
 * cannot restate, a bundler plugin's own `resolveId` — is the tree the only
 * text that has the directives, and then it is what is judged.
 *
 * A stylesheet that reaches nothing of ours is still the project's entry when
 * the lookup names it — the file the app links, with its theme behind an
 * `@import` nothing could open — so it compiles, and the compile reports the
 * import (RI-1041). Only a file with such an import can be that; any other is
 * skipped, and is the candidate the lookup passed over when it is that one.
 *
 * The question of kind is about the set, not about this file: this one is the
 * entry when it is the file the project's entry lookup names, and a
 * referencing stylesheet when everything it would contribute to a theme is
 * already inside that entry — a component that `@import`s it, or a partial it
 * `@import`s. Compiled as an entry either one puts a second preflight and a
 * second `:root` in the bundle, below the entry's, where they override the
 * author's own element rules. See project/entry-kind.ts for the rule and
 * compile/reference.ts for the compile.
 *
 * Every stylesheet read here is read under `input.from`, the one identity the
 * pass has for the file, so the kind decision and the compile read one
 * `Stylesheet` — its `@import`s inlined once, through one resolver.
 */
function decideCompile(input: Input, tree: InlinedTree, pass: Pass): CompileDecision {
	const { from, authored, raw } = input;
	const own = reachOf(pass.sheet(authored, from));
	const judgedByTree = !own.ours && authored !== raw && reachOf(pass.sheet(raw, from)).ours;
	if (!own.ours && !judgedByTree) {
		if (from === undefined || !own.unread) return SKIP;
		const { lookup } = pass.opened();
		if (lookup.entry?.path !== from) return { kind: "skip", findings: findingsAt(lookup, from) };
	}

	const { lookup } = pass.opened();
	const judged = pass.sheet(judgedByTree ? tree.css : authored, from);
	return {
		kind: isEntry(judged, scopeOf(entrySheetOf(lookup))) ? "entry" : "referencing",
		findings: findingsAt(lookup, from),
	};
}

/**
 * The applying imports `root` holds inlined into it ({@link inlinedTreeOf}),
 * then the decision about it ({@link decideCompile}), in that order: the
 * decision is about the text the compile will read, and touches nothing
 * itself. A skipped stylesheet has none to inline: an import that applies
 * classes is activation, so the file importing it reaches ours through it.
 */
export function decided(
	root: Root,
	input: Input,
	pass: Pass,
): { readonly tree: InlinedTree; readonly decision: CompileDecision } {
	const tree = inlinedTreeOf(root, input, pass.imports);
	return { tree, decision: decideCompile(input, tree, pass) };
}

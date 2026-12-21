/**
 * A module as TypeScript reads it, for the policy tests that ask what a
 * module's code says — which codes it writes, which calls it makes, which
 * names it declares, what it takes off a call's result. A doc comment that
 * quotes a code, a call or a regex is
 * not code: reading with TypeScript's own parser settles that once, the way
 * `tsc` settles it, rather than per test with a line-start heuristic.
 *
 * Every reader but {@link commentsBlanked} is one {@link collect} walk
 * with its own `pick`, so a new reader is a function of one node. Each parse
 * is kept, keyed by the module's name and checked against its text: a guard
 * run reads each suite with several readers.
 */

import ts from "typescript";
import { parseModule } from "../../../scripts/lib/ts-module.mjs";
import { readRepoFile } from "./repo.js";

const parsedCache = new Map<string, ts.SourceFile>();

/** `text` parsed as the module `name`, once while its text stays the same: the one parse every reader of a module reads. */
export function parsed(text: string, name: string): ts.SourceFile {
	const cached = parsedCache.get(name);
	if (cached !== undefined && cached.text === text) return cached;
	const source = parseModule(text, name);
	parsedCache.set(name, source);
	return source;
}

/**
 * The 1-based line `node` starts on in `source`, its leading trivia left out.
 */
export function lineOf(source: ts.SourceFile, node: ts.Node): number {
	return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/**
 * What `pick` answers for each node of `source`, in source order, the nodes it
 * answers `undefined` for left out. Comments are trivia, not nodes, so a reader
 * built on this never reads one.
 */
export function collect<T>(
	source: ts.SourceFile,
	pick: (node: ts.Node, source: ts.SourceFile) => T | undefined,
): T[] {
	const found: T[] = [];
	const visit = (node: ts.Node) => {
		const picked = pick(node, source);
		if (picked !== undefined) found.push(picked);
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

/**
 * `text` with every comment blanked to spaces, line breaks kept, so a line
 * number in the result is the line number in the file. Strings and patterns
 * stay: the spellings a policy reads for live in them.
 *
 * The CLI's reading of a Vite config (`walkCode`) blanks string contents as
 * well, deliberately: it looks for code a config runs, and a string runs
 * nothing. A policy test looks for spellings, and a spelling is as often in a
 * string as out of one.
 */
export function commentsBlanked(text: string, name = "module.ts"): string {
	const source = parsed(text, name);
	const chars = text.split("");
	const blanked = new Set<number>();
	const blank = (pos: number, end: number) => {
		if (blanked.has(pos)) return;
		blanked.add(pos);
		for (let i = pos; i < end; i++) if (chars[i] !== "\n") chars[i] = " ";
	};
	// Every comment is trivia on some token, leading or trailing it, and
	// `getChildren` reaches every token, punctuation included — which
	// `forEachChild`, and so `collect`, does not.
	const visit = (node: ts.Node) => {
		ts.forEachLeadingCommentRange(text, node.getFullStart(), blank);
		ts.forEachTrailingCommentRange(text, node.getEnd(), blank);
		for (const child of node.getChildren(source)) visit(child);
	};
	visit(source);
	return chars.join("");
}

const codeLinesCache = new Map<string, ReadonlyArray<readonly [number, string]>>();

/**
 * The lines of a module in the checkout that hold code, as `[line number,
 * text]`, trimmed: what {@link commentsBlanked} leaves, less the lines it left
 * blank.
 */
export function codeLines(rel: string): ReadonlyArray<readonly [number, string]> {
	let lines = codeLinesCache.get(rel);
	if (lines === undefined) {
		lines = commentsBlanked(readRepoFile(rel), rel)
			.split("\n")
			.map((line, index) => [index + 1, line.trim()] as const)
			.filter(([, line]) => line !== "");
		codeLinesCache.set(rel, lines);
	}
	return lines;
}

/** One string a module writes, and the line it starts on. */
export interface WrittenString {
	readonly text: string;
	readonly line: number;
}

/**
 * Every string a module writes, with its line: string literals, template text
 * between its substitutions, and literal types, in source order. Comments
 * write nothing. A template's head, middles and tail are each one string, so
 * `` `${ACTIVATE}…` `` writes `…`, and `` `@import "x";\n${rest}` `` writes
 * its head. The strings alone are `literalsOf(text).map(({ text }) => text)`.
 */
export function literalsOf(text: string, name = "module.ts"): WrittenString[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isStringLiteral(node) ||
		ts.isNoSubstitutionTemplateLiteral(node) ||
		ts.isTemplateHead(node) ||
		ts.isTemplateMiddle(node) ||
		ts.isTemplateTail(node)
			? { text: node.text, line: lineOf(source, node) }
			: undefined,
	);
}

/** One call a module makes: its callee as written, its arguments' code, and its line. */
export interface Call {
	/** The callee's code, such as `vi.spyOn` or `DEV_CONSOLE.report`. */
	readonly callee: string;
	/** Each argument's code as written, its leading comment left out. */
	readonly args: readonly string[];
	/** The 1-based line the call starts on. */
	readonly line: number;
}

/**
 * Every call a module makes, in source order — `new` expressions and tagged
 * templates aside. A call quoted in a comment or a string is not one.
 *
 *     callsOf(text).filter(({ callee, args }) => callee === "vi.spyOn" && args[0] === "console")
 */
export function callsOf(text: string, name = "module.ts"): Call[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isCallExpression(node)
			? {
					callee: node.expression.getText(source),
					args: node.arguments.map((arg) => arg.getText(source)),
					line: lineOf(source, node),
				}
			: undefined,
	);
}

/** One member a module reads: the whole access as written, and its line. */
export interface MemberRead {
	/** The access's code, such as `readTheme(css).theme` or `node.ownerDocument.activeElement`. */
	readonly text: string;
	readonly line: number;
}

/**
 * Every property access a module makes, in source order, each chain once per
 * link: `a.b.c` reads `a.b.c` and `a.b`. Optional chains are accesses too.
 */
export function membersOf(text: string, name = "module.ts"): MemberRead[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isPropertyAccessExpression(node)
			? { text: node.getText(source), line: lineOf(source, node) }
			: undefined,
	);
}

/** What a module takes off one call's result, by member or by destructuring. */
export interface Projection {
	/** The call's callee, such as `readTheme`, an `await` before the call left off. */
	readonly callee: string;
	/**
	 * The properties taken, by the result's own names: `{ theme: t }` takes
	 * `theme`, and a rest element takes `...`.
	 */
	readonly takes: readonly string[];
	/** The code as written: the access, or the binding and its initializer. */
	readonly text: string;
	readonly line: number;
}

/**
 * Every property a module takes straight off a call's result, in source order:
 * a member, `readTheme(css).theme`, or a destructuring,
 * `const { theme, codes } = readTheme(css)`. Either form with `await` before
 * the call is one too.
 */
export function projectionsOf(text: string, name = "module.ts"): Projection[] {
	const callOf = (node: ts.Expression): ts.CallExpression | undefined => {
		let inner = node;
		while (ts.isParenthesizedExpression(inner) || ts.isAwaitExpression(inner)) {
			inner = inner.expression;
		}
		return ts.isCallExpression(inner) ? inner : undefined;
	};
	return collect(parsed(text, name), (node, source) => {
		if (ts.isPropertyAccessExpression(node)) {
			const call = callOf(node.expression);
			if (call === undefined) return undefined;
			return {
				callee: call.expression.getText(source),
				takes: [node.name.text],
				text: node.getText(source),
				line: lineOf(source, node),
			};
		}
		if (
			ts.isVariableDeclaration(node) &&
			ts.isObjectBindingPattern(node.name) &&
			node.initializer !== undefined
		) {
			const call = callOf(node.initializer);
			if (call === undefined) return undefined;
			return {
				callee: call.expression.getText(source),
				takes: node.name.elements.map((element) =>
					element.dotDotDotToken !== undefined
						? "..."
						: (element.propertyName ?? element.name).getText(source),
				),
				text: node.getText(source),
				line: lineOf(source, node),
			};
		}
		return undefined;
	});
}

/** One name a module declares, and the line it is declared on. */
export interface DeclaredName {
	readonly name: string;
	readonly line: number;
}

/**
 * Every name a module declares with a binding of its own — a `const`, `let`
 * or `var` (destructured names included), a function, a class — at any depth.
 * Parameters and imported names are not declarations of the module's own.
 */
export function declaredNamesOf(text: string, name = "module.ts"): DeclaredName[] {
	const names = (binding: ts.BindingName): string[] =>
		ts.isIdentifier(binding)
			? [binding.text]
			: binding.elements.flatMap((element) =>
					ts.isOmittedExpression(element) ? [] : names(element.name),
				);
	return collect(parsed(text, name), (node, source) => {
		if (ts.isVariableDeclaration(node)) {
			return names(node.name).map((declared) => ({ name: declared, line: lineOf(source, node) }));
		}
		if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
			return [{ name: node.name.text, line: lineOf(source, node) }];
		}
		return undefined;
	}).flat();
}

/**
 * What a module imports, read with the compiler's own parser
 * (scripts/lib/ts-module.mjs): which module reads which name, for the policy
 * tests. {@link importsOf} answers for TypeScript and plain `.mjs` alike, and
 * {@link collect} is the walk every reader of a module's nodes is built on.
 */

import ts from "typescript";
import { exportBindings, parseModule } from "../../scripts/lib/ts-module.mjs";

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
 * One name an import reads from the module it names, by that module's own
 * name for it: `default` for a default import, `a` for `{ a as b }`.
 */
export interface ImportedName {
	readonly name: string;
	readonly typeOnly: boolean;
}

/**
 * One module a module names, as written.
 *
 * `typeOnly` is the statement's own: `import type`, `export type … from`, or an
 * `import("…")` in a type position, erased before anything runs. Under
 * `verbatimModuleSyntax` an `import { type A }` still loads its module, so only
 * its name is marked.
 *
 * `names` is what the statement reads, or `"*"` where that cannot be listed: an
 * `export *`, or a namespace or module object used as a whole. A namespace read
 * only as `ns.a` and `ns.b` reads `a` and `b`; a bare `import "…"` reads
 * nothing.
 *
 * `reexport` says the statement passes names on: an `export … from`, or an
 * import whose binding a later `export { … }` or `export default` publishes.
 *
 * `kind` is the form that names the module: `import` (`import … from` and a
 * bare `import`), `export` (`export … from`), `dynamic` (an `import()` call) or
 * `type` (an `import("…")` type). `start` and `end` are where that statement,
 * call or type sits in the text — its own text, comments before it left out,
 * the `;` that ends a statement included — for a writer that rewrites it.
 */
export interface ModuleImport {
	readonly specifier: string;
	readonly kind: "import" | "export" | "dynamic" | "type";
	readonly typeOnly: boolean;
	readonly names: readonly ImportedName[] | "*";
	readonly reexport: boolean;
	readonly line: number;
	readonly start: number;
	readonly end: number;
}

/** What one reader below makes of a statement, call or type: all of {@link ModuleImport} but where it sits. */
type ReadImport = Omit<ModuleImport, "line" | "start" | "end">;

/**
 * The names read off a namespace or module object bound to `alias`: each
 * `alias.x` (or `alias.X` in a type), or `"*"` once the binding is used any
 * other way — passed on, spread, indexed. `binding` is the identifier that
 * declares it, which is no use of it.
 */
function namesReadOff(
	source: ts.SourceFile,
	alias: string,
	binding: ts.Node,
): ImportedName[] | "*" {
	const read = new Map<string, boolean>();
	let whole = false;
	/** A property's or a member's own name, which only spells the alias. */
	const spellsOnly = (node: ts.Identifier) => {
		const parent = node.parent;
		return (
			((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) &&
				parent.name === node) ||
			(ts.isQualifiedName(parent) && parent.right === node) ||
			((ts.isPropertySignature(parent) ||
				ts.isPropertyDeclaration(parent) ||
				ts.isMethodDeclaration(parent) ||
				ts.isMethodSignature(parent) ||
				ts.isJsxAttribute(parent)) &&
				parent.name === node)
		);
	};
	const visit = (node: ts.Node) => {
		if (whole) return;
		if (ts.isIdentifier(node) && node.text === alias && node !== binding && !spellsOnly(node)) {
			const parent = node.parent;
			if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
				read.set(parent.name.text, false);
			} else if (ts.isQualifiedName(parent) && parent.left === node) {
				if (!read.has(parent.right.text)) read.set(parent.right.text, true);
			} else if (!ts.isImportSpecifier(parent) && !ts.isExportSpecifier(parent)) {
				whole = true;
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	if (whole) return "*";
	return [...read].map(([name, typeOnly]) => ({ name, typeOnly }));
}

/**
 * What an `import("…")` call reads: the properties it is destructured into or
 * read as, or `"*"` when the module object goes anywhere else.
 */
function namesOfDynamicImport(
	source: ts.SourceFile,
	call: ts.CallExpression,
): ImportedName[] | "*" {
	let use = call.parent;
	while (ts.isParenthesizedExpression(use) || ts.isAwaitExpression(use)) use = use.parent;
	if (ts.isExpressionStatement(use)) return [];
	if (ts.isPropertyAccessExpression(use)) return [{ name: use.name.text, typeOnly: false }];
	if (ts.isVariableDeclaration(use)) {
		if (ts.isObjectBindingPattern(use.name)) {
			const names: ImportedName[] = [];
			for (const element of use.name.elements) {
				if (element.dotDotDotToken) return "*";
				const key = element.propertyName ?? element.name;
				if (!ts.isIdentifier(key)) return "*";
				names.push({ name: key.text, typeOnly: false });
			}
			return names;
		}
		if (ts.isIdentifier(use.name)) return namesReadOff(source, use.name.text, use.name);
	}
	return "*";
}

/**
 * The local bindings a module's own `export { … }` or `export default` publishes:
 * the `local` of those forms, as the shared classifier reads them
 * (`exportBindings`, scripts/lib/ts-module.mjs).
 */
function publishedBindings(source: ts.SourceFile): Set<string> {
	return new Set(
		source.statements
			.flatMap(exportBindings)
			.filter(({ form }) => form === "list" || form === "default")
			.flatMap(({ local }) => (local === undefined ? [] : [local])),
	);
}

/** An `import … from` or a bare `import`. */
function readImportDeclaration(
	node: ts.ImportDeclaration,
	specifier: ts.StringLiteral,
	source: ts.SourceFile,
	published: ReadonlySet<string>,
): ReadImport {
	const clause = node.importClause;
	const typeOnly = clause?.isTypeOnly ?? false;
	let names: ImportedName[] | "*" = [];
	const locals: string[] = [];
	if (clause?.name) {
		names.push({ name: "default", typeOnly });
		locals.push(clause.name.text);
	}
	const bindings = clause?.namedBindings;
	if (bindings && ts.isNamespaceImport(bindings)) {
		const read = namesReadOff(source, bindings.name.text, bindings.name);
		names =
			read === "*"
				? "*"
				: [...names, ...read.map((n) => ({ ...n, typeOnly: typeOnly || n.typeOnly }))];
		locals.push(bindings.name.text);
	} else if (bindings) {
		for (const element of bindings.elements) {
			names.push({
				name: (element.propertyName ?? element.name).text,
				typeOnly: typeOnly || element.isTypeOnly,
			});
			locals.push(element.name.text);
		}
	}
	return {
		specifier: specifier.text,
		kind: "import",
		typeOnly,
		names,
		reexport: locals.some((local) => published.has(local)),
	};
}

/**
 * An `export … from`: the names its bindings read of the module it names, by
 * that module's own name for each (`local`), or `"*"` for an `export *` and a
 * namespace export.
 */
function readExportFrom(node: ts.ExportDeclaration, specifier: ts.StringLiteral): ReadImport {
	const bindings = exportBindings(node);
	return {
		specifier: specifier.text,
		kind: "export",
		typeOnly: node.isTypeOnly,
		names: bindings.some(({ form, local }) => form !== "from" || local === "*")
			? "*"
			: bindings.map(({ local = "", typeOnly }) => ({ name: local, typeOnly })),
		reexport: true,
	};
}

/** An `import("…")` call. */
function readDynamicImport(
	node: ts.CallExpression,
	specifier: ts.StringLiteralLike,
	source: ts.SourceFile,
): ReadImport {
	return {
		specifier: specifier.text,
		kind: "dynamic",
		typeOnly: false,
		names: namesOfDynamicImport(source, node),
		reexport: false,
	};
}

/**
 * An `import("…")` type. `import("x").A.B` reads `A` of the module: the
 * qualifier's leftmost name.
 */
function readImportType(node: ts.ImportTypeNode, specifier: ts.StringLiteral): ReadImport {
	let first = node.qualifier;
	while (first !== undefined && ts.isQualifiedName(first)) first = first.left;
	return {
		specifier: specifier.text,
		kind: "type",
		typeOnly: true,
		names: first === undefined ? "*" : [{ name: first.text, typeOnly: true }],
		reexport: false,
	};
}

/**
 * Every module a module names — `import … from`, a bare `import`, `export …
 * from`, a dynamic `import()` and an `import("…")` type — in source order, with
 * the names each reads. A doc comment that quotes an import is not one: this is
 * the compiler's reading, not a pattern over the text. `name` is the module's
 * path; its extension picks TS, TSX or JS.
 */
export function importsOf(text: string, name = "module.ts"): ModuleImport[] {
	const source = parseModule(text, name);
	const published = publishedBindings(source);
	const read = (node: ts.Node): ReadImport | null => {
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			return readImportDeclaration(node, node.moduleSpecifier, source, published);
		}
		if (
			ts.isExportDeclaration(node) &&
			node.moduleSpecifier !== undefined &&
			ts.isStringLiteral(node.moduleSpecifier)
		) {
			return readExportFrom(node, node.moduleSpecifier);
		}
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword &&
			node.arguments[0] !== undefined &&
			ts.isStringLiteralLike(node.arguments[0])
		) {
			return readDynamicImport(node, node.arguments[0], source);
		}
		if (
			ts.isImportTypeNode(node) &&
			ts.isLiteralTypeNode(node.argument) &&
			ts.isStringLiteral(node.argument.literal)
		) {
			return readImportType(node, node.argument.literal);
		}
		return null;
	};

	return collect(source, (node) => {
		const found = read(node);
		return found === null
			? undefined
			: { ...found, line: lineOf(source, node), start: node.getStart(source), end: node.end };
	});
}

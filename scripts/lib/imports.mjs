// @ts-check

/**
 * What a module imports, read with the compiler's own parser
 * (`./ts-module.mjs`). The policy tests ask it — which module reads which name.
 * {@link importsOf} answers for TypeScript and plain
 * `.mjs` alike.
 */

import ts from "typescript";
import { collect, exportBindings, lineOf, parseModule } from "./ts-module.mjs";

/**
 * One name an import reads from the module it names, by that module's own
 * name for it: `default` for a default import, `a` for `{ a as b }`.
 *
 * @typedef {{ readonly name: string; readonly typeOnly: boolean }} ImportedName
 */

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
 *
 * @typedef {{
 *   readonly specifier: string;
 *   readonly kind: "import" | "export" | "dynamic" | "type";
 *   readonly typeOnly: boolean;
 *   readonly names: readonly ImportedName[] | "*";
 *   readonly reexport: boolean;
 *   readonly line: number;
 *   readonly start: number;
 *   readonly end: number;
 * }} ModuleImport
 */

/**
 * The names read off a namespace or module object bound to `alias`: each
 * `alias.x` (or `alias.X` in a type), or `"*"` once the binding is used any
 * other way — passed on, spread, indexed.
 *
 * @param {ts.SourceFile} source
 * @param {string} alias
 * @param {ts.Node} binding The identifier that declares it, which is no use of it.
 * @returns {ImportedName[] | "*"}
 */
function namesReadOff(source, alias, binding) {
	/** @type {Map<string, boolean>} */
	const read = new Map();
	let whole = false;
	/** A property's or a member's own name, which only spells the alias. @param {ts.Identifier} node */
	const spellsOnly = (node) => {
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
	/** @param {ts.Node} node */
	const visit = (node) => {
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
 *
 * @param {ts.SourceFile} source
 * @param {ts.CallExpression} call
 * @returns {ImportedName[] | "*"}
 */
function namesOfDynamicImport(source, call) {
	let use = call.parent;
	while (ts.isParenthesizedExpression(use) || ts.isAwaitExpression(use)) use = use.parent;
	if (ts.isExpressionStatement(use)) return [];
	if (ts.isPropertyAccessExpression(use)) return [{ name: use.name.text, typeOnly: false }];
	if (ts.isVariableDeclaration(use)) {
		if (ts.isObjectBindingPattern(use.name)) {
			/** @type {ImportedName[]} */
			const names = [];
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
 * (`exportBindings`, `./ts-module.mjs`).
 *
 * @param {ts.SourceFile} source
 * @returns {Set<string>}
 */
function publishedBindings(source) {
	return new Set(
		source.statements
			.flatMap(exportBindings)
			.filter(({ form }) => form === "list" || form === "default")
			.flatMap(({ local }) => (local === undefined ? [] : [local])),
	);
}

/**
 * An `import … from` or a bare `import`.
 *
 * @param {ts.ImportDeclaration} node
 * @param {ts.SourceFile} source
 * @param {ReadonlySet<string>} published
 */
function readImportDeclaration(node, source, published) {
	const clause = node.importClause;
	const typeOnly = clause?.isTypeOnly ?? false;
	/** @type {ImportedName[] | "*"} */
	let names = [];
	/** @type {string[]} */
	const locals = [];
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
		specifier: /** @type {ts.StringLiteral} */ (node.moduleSpecifier).text,
		kind: /** @type {const} */ ("import"),
		typeOnly,
		names,
		reexport: locals.some((local) => published.has(local)),
	};
}

/**
 * An `export … from`: the names its bindings read of the module it names, by
 * that module's own name for each (`local`), or `"*"` for an `export *` and a
 * namespace export.
 *
 * @param {ts.ExportDeclaration} node
 */
function readExportFrom(node) {
	const bindings = exportBindings(node);
	return {
		specifier: /** @type {ts.StringLiteral} */ (node.moduleSpecifier).text,
		kind: /** @type {const} */ ("export"),
		typeOnly: node.isTypeOnly,
		names: bindings.some(({ form, local }) => form !== "from" || local === "*")
			? /** @type {const} */ ("*")
			: bindings.map(({ local = "", typeOnly }) => ({ name: local, typeOnly })),
		reexport: true,
	};
}

/**
 * An `import("…")` call.
 *
 * @param {ts.CallExpression} node
 * @param {ts.SourceFile} source
 */
function readDynamicImport(node, source) {
	return {
		specifier: /** @type {ts.StringLiteralLike} */ (node.arguments[0]).text,
		kind: /** @type {const} */ ("dynamic"),
		typeOnly: false,
		names: namesOfDynamicImport(source, node),
		reexport: false,
	};
}

/**
 * An `import("…")` type. `import("x").A.B` reads `A` of the module: the
 * qualifier's leftmost name.
 *
 * @param {ts.ImportTypeNode} node
 * @param {ts.StringLiteral} specifier
 */
function readImportType(node, specifier) {
	let first = node.qualifier;
	while (first !== undefined && ts.isQualifiedName(first)) first = first.left;
	return {
		specifier: specifier.text,
		kind: /** @type {const} */ ("type"),
		typeOnly: true,
		names:
			first === undefined ? /** @type {const} */ ("*") : [{ name: first.text, typeOnly: true }],
		reexport: false,
	};
}

/**
 * Every module a module names — `import … from`, a bare `import`, `export …
 * from`, a dynamic `import()` and an `import("…")` type — in source order, with
 * the names each reads. A doc comment that quotes an import is not one: this is
 * the compiler's reading, not a pattern over the text.
 *
 * @param {string} text
 * @param {string} [name] The module's path; its extension picks TS, TSX or JS.
 * @returns {ModuleImport[]}
 */
export function importsOf(text, name = "module.ts") {
	const source = parseModule(text, name);
	const published = publishedBindings(source);
	/** @param {ts.Node} node */
	const read = (node) => {
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			return readImportDeclaration(node, source, published);
		}
		if (
			ts.isExportDeclaration(node) &&
			node.moduleSpecifier !== undefined &&
			ts.isStringLiteral(node.moduleSpecifier)
		) {
			return readExportFrom(node);
		}
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword &&
			node.arguments[0] !== undefined &&
			ts.isStringLiteralLike(node.arguments[0])
		) {
			return readDynamicImport(node, source);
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

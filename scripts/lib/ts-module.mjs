// @ts-check

/**
 * A module's text, parsed by the compiler, and what each of its statements
 * exports. What a script or a policy test reads of a module is the compiler's
 * own reading, not a pattern over the text; and the export forms are
 * classified once ({@link exportBindings}), for the reader of exports and the
 * reader of imports alike.
 */

import ts from "typescript";

/** @param {string} name */
function scriptKindOf(name) {
	if (name.endsWith(".tsx")) return ts.ScriptKind.TSX;
	if (name.endsWith(".jsx")) return ts.ScriptKind.JSX;
	if (/\.[cm]?js$/.test(name)) return ts.ScriptKind.JS;
	return ts.ScriptKind.TS;
}

/**
 * `text` parsed with parents set, so a node can name its own text and walk up.
 *
 * @param {string} text
 * @param {string} name The module's path; its extension picks TS, TSX, JSX or JS.
 * @returns {ts.SourceFile}
 */
export function parseModule(text, name) {
	return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, scriptKindOf(name));
}

/**
 * The 1-based line `node` starts on in `source`, its leading trivia left out.
 *
 * @param {ts.SourceFile} source
 * @param {ts.Node} node
 * @returns {number}
 */
export function lineOf(source, node) {
	return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/**
 * What `pick` answers for each node of `source`, in source order, the nodes it
 * answers `undefined` for left out. Comments are trivia, not nodes, so a reader
 * built on this never reads one.
 *
 * @template T
 * @param {ts.SourceFile} source
 * @param {(node: ts.Node, source: ts.SourceFile) => T | undefined} pick
 * @returns {T[]}
 */
export function collect(source, pick) {
	/** @type {T[]} */
	const found = [];
	/** @param {ts.Node} node */
	const visit = (node) => {
		const picked = pick(node, source);
		if (picked !== undefined) found.push(picked);
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

/**
 * How a top-level statement publishes a name:
 *
 * - `declared`: where it is declared, `export function Button`.
 * - `list`: `export { a, b as c }`, with no `from`.
 * - `from`: `export { a } from "./a.js"` or `export * as a from "./a.js"`.
 * - `default`: `export default`.
 * - `star`: `export * from "./a.js"`.
 * - `unread`: a form this does not read — an `export =`, or an `export *` of a
 *   package rather than a module of the repository.
 *
 * @typedef {"declared" | "list" | "from" | "default" | "star" | "unread"} ExportForm
 */

/**
 * One name a statement publishes, read once for every reader of exports and
 * imports (`./exports.mjs`, `./imports.mjs`).
 *
 * - `exported` is the name a consumer imports: `export { a as b }` gives `b`,
 *   `export { a as default }` and `export default` give `default`, and an
 *   `export *` gives `*`. For `unread` it is the statement's first line, for
 *   the error that names it.
 * - `local` is the name the binding has where it comes from: the module's own
 *   (`a` of `export { a as b }`, the identifier of `export default a`, the
 *   declared name), or that of the module `specifier` names (`a` of
 *   `export { a as b } from`); `*` for a whole module; none for an expression.
 * - `specifier` is the module an `export … from` names, as written.
 *
 * @typedef {{
 *   readonly form: ExportForm;
 *   readonly exported: string;
 *   readonly local: string | undefined;
 *   readonly specifier: string | undefined;
 *   readonly typeOnly: boolean;
 * }} ExportBinding
 */

/**
 * @param {ts.Statement} statement
 * @param {string | undefined} [specifier]
 * @returns {ExportBinding}
 */
const unread = (statement, specifier) => ({
	form: "unread",
	exported: statement.getText().split("\n")[0],
	local: undefined,
	specifier,
	typeOnly: false,
});

/**
 * The names a variable declaration binds: its identifier, or each of a pattern's,
 * as `export const [a, { b }] = c` binds `a` and `b`.
 *
 * @param {ts.BindingName} name
 * @returns {string[]}
 */
function bindingNames(name) {
	if (ts.isIdentifier(name)) return [name.text];
	return name.elements.flatMap((element) =>
		ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
	);
}

/**
 * The names one exported declaration publishes, by kind; a form this does not
 * read gives none of them, `null`.
 *
 * @param {ts.Statement} statement
 * @returns {{ type: boolean; names: string[] } | null}
 */
function declarationNames(statement) {
	if (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) {
		return { type: true, names: [statement.name.text] };
	}
	if (
		ts.isFunctionDeclaration(statement) ||
		ts.isClassDeclaration(statement) ||
		ts.isEnumDeclaration(statement)
	) {
		return { type: false, names: statement.name ? [statement.name.text] : [] };
	}
	if (ts.isVariableStatement(statement)) {
		return {
			type: false,
			names: statement.declarationList.declarations.flatMap(({ name }) => bindingNames(name)),
		};
	}
	return null;
}

/**
 * The bindings of an `export …` statement that names no declaration.
 *
 * @param {ts.ExportDeclaration} statement
 * @returns {ExportBinding[]}
 */
function exportDeclarationBindings(statement) {
	const specifier =
		statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
			? statement.moduleSpecifier.text
			: undefined;
	const clause = statement.exportClause;
	if (clause === undefined) {
		if (specifier?.startsWith(".") !== true) return [unread(statement, specifier)];
		return [{ form: "star", exported: "*", local: "*", specifier, typeOnly: statement.isTypeOnly }];
	}
	if (ts.isNamespaceExport(clause)) {
		return [
			{
				form: "from",
				exported: clause.name.text,
				local: "*",
				specifier,
				typeOnly: statement.isTypeOnly,
			},
		];
	}
	return clause.elements.map((element) => ({
		form: specifier === undefined ? "list" : "from",
		exported: element.name.text,
		local: (element.propertyName ?? element.name).text,
		specifier,
		typeOnly: statement.isTypeOnly || element.isTypeOnly,
	}));
}

/**
 * Every name one top-level statement of a module publishes, however it is
 * written; none for a statement that exports nothing.
 *
 * @param {ts.Statement} statement
 * @returns {ExportBinding[]}
 */
export function exportBindings(statement) {
	if (ts.isExportDeclaration(statement)) return exportDeclarationBindings(statement);
	if (ts.isExportAssignment(statement)) {
		if (statement.isExportEquals) return [unread(statement)];
		const local = ts.isIdentifier(statement.expression) ? statement.expression.text : undefined;
		return [{ form: "default", exported: "default", local, specifier: undefined, typeOnly: false }];
	}
	const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
	if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
	if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) {
		return [
			{
				form: "default",
				exported: "default",
				local: undefined,
				specifier: undefined,
				typeOnly: false,
			},
		];
	}
	const declaration = declarationNames(statement);
	if (declaration === null) return [unread(statement)];
	return declaration.names.map((name) => ({
		form: "declared",
		exported: name,
		local: name,
		specifier: undefined,
		typeOnly: declaration.type,
	}));
}

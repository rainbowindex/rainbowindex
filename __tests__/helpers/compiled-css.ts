/**
 * What a compile wrote, read back the one way every suite reads it: parsed
 * (PostCSS, the parser the plugin runs inside), never matched by pattern, so a
 * brace in a string or a comment is text, a nested block is a block, and a
 * reader answers the same however the printer spaced the stylesheet. A reader
 * that hands text back prints it through the engine's own printer
 * (src/css/print.ts), so the two cannot disagree on how a declaration reads.
 *
 * A stylesheet compiles as one of two things. The project's entry owns the
 * generated stylesheet: preflight, and the `:root` that declares the theme's
 * tokens. A stylesheet that only applies classes — a CSS module, a component's
 * stylesheet — expands against the entry's theme and writes its own rules, with
 * at most a `:where(:root)` block of the tokens they read, which loses to the
 * entry's `:root` wherever the two meet. Landing after the entry in a bundle, a
 * second preflight or a second bare `:root` resets the project's values across
 * the whole app, so the markers below are the output's signature of the kind,
 * and they are spelled here once.
 *
 * Whether text is CSS a browser-grade parser accepts, and what it lowers to, is
 * another question, with its own oracle (css-parse.ts).
 */

import postcss, {
	type AtRule,
	type ChildNode,
	type Container,
	type Declaration,
	type Node,
	type Root,
	type Rule,
} from "postcss";
import { printDeclaration } from "../../src/css/print.js";

/** `css`, parsed. */
export function readCSS(css: string | Root): Root {
	return typeof css === "string" ? postcss.parse(css) : css;
}

/** One selector or prelude, its whitespace collapsed, as a key that survives the printer. */
export const normal = (selector: string): string =>
	selector.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

/**
 * `css` with every run of whitespace one space and a block's optional last `;`
 * dropped, so a rule reads the same however the printer spaced it.
 */
export function collapse(css: string): string {
	return css.replace(/\s+/g, " ").replace(/; \}/g, " }").trim();
}

/** A declaration as the printer writes it: `prop: value;`. */
function printed({ prop, value, important }: Declaration): string {
	return printDeclaration(prop, value, important);
}

/** The selectors of a rule's list, each {@link normal}. */
const selectorsOf = (rule: Rule): string[] => rule.selectors.map(normal);

/** Every rule of `root`, at any depth, in document order. */
function rulesIn(root: Root): Rule[] {
	const rules: Rule[] = [];
	root.walkRules((rule) => {
		rules.push(rule);
	});
	return rules;
}

// ---------------------------------------------------------------------------
// The kind a compile wrote
// ---------------------------------------------------------------------------

/** Whether `rule` is preflight's first: `*, ::before, ::after` setting `box-sizing: border-box`. */
function isPreflight(rule: Rule): boolean {
	// `*::before` or `::before`, with one colon or two.
	const list = selectorsOf(rule)
		.map((s) => s.replace(/^\*(?=:)/, "").replace("::", ":"))
		.join(", ");
	if (list !== "*, :before, :after") return false;
	const first = rule.nodes.find((node): node is Declaration => node.type === "decl");
	return first?.prop === "box-sizing" && first.value === "border-box";
}

/** Whether `rule` is on `:root` itself — not `:where(:root)`, whose specificity is zero. */
const isBareRoot = (rule: Rule): boolean => selectorsOf(rule).includes(":root");

/** How many preflights `css` carries: one in a bundle with one entry, and none without one. */
export function preflightsIn(css: string): number {
	return rulesIn(readCSS(css)).filter(isPreflight).length;
}

/**
 * What one stylesheet's compile wrote it as: `"entry"` with preflight and a bare
 * `:root`, `"referencing"` with neither. Output that has one and not the other
 * is no compile either kind makes, and throws; so does a second preflight. Read
 * it off a compile with preflight on — `@preflight off` takes the entry's marker
 * away.
 */
export function compiledAs(css: string): "entry" | "referencing" {
	const preflights = preflightsIn(css);
	const root = rootBlocksIn(css) > 0;
	if (preflights > 1) throw new Error(`The output carries ${preflights} preflights.`);
	if (preflights === 1 && root) return "entry";
	if (preflights === 0 && !root) return "referencing";
	throw new Error(
		preflights === 1
			? "The output carries preflight but no `:root`: neither an entry nor a referencing stylesheet."
			: "The output carries a bare `:root` but no preflight: neither an entry nor a referencing stylesheet.",
	);
}

/** How many rules on a bare `:root` `css` carries: one per entry compile, none in a referencing one. */
export function rootBlocksIn(css: string): number {
	return rulesIn(readCSS(css)).filter(isBareRoot).length;
}

/**
 * Where the last of preflight's heading resets starts in `css`, or -1 when it
 * holds none: an author's own heading rule placed before it loses to the reset.
 */
export function lastResetHeadings(css: string): number {
	const resets = rulesIn(readCSS(css)).filter(
		(rule) => selectorsOf(rule).join(", ") === "h1, h2, h3, h4, h5, h6",
	);
	return resets.at(-1)?.source?.start?.offset ?? -1;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** The `:where(:root)` block a referencing stylesheet writes for the tokens its rules read. */
const isTokenLayer = (rule: Rule): boolean => normal(rule.selector) === ":where(:root)";

/** Every value `css` declares for `--<name>`, in order, at any depth. */
export function declared(css: string, name: string): string[] {
	const values: string[] = [];
	readCSS(css).walkDecls(`--${name}`, (decl) => {
		values.push(decl.value);
	});
	return values;
}

/**
 * {@link declared}, leaving out the `:where(:root)` blocks a referencing
 * stylesheet writes: at zero specificity, for a token the entry's own compile
 * never used, such a block fills a hole and loses to everything, so it is no
 * second answer for the token.
 */
export function declaredOutsideTokenLayer(css: string, name: string): string[] {
	const values: string[] = [];
	readCSS(css).walkDecls(`--${name}`, (decl) => {
		if (decl.parent?.type === "rule" && isTokenLayer(decl.parent as Rule)) return;
		values.push(decl.value);
	});
	return values;
}

/**
 * The declarations of the `:where(:root)` block a referencing stylesheet wrote,
 * each as the printer writes it (`--name: value;`), or none when it wrote no
 * block.
 */
export function tokenLayer(css: string): string[] {
	const layer = rulesIn(readCSS(css)).find(isTokenLayer);
	return layer === undefined ? [] : layer.nodes.filter(isDeclaration).map(printed);
}

/** The custom properties `:root` declares. */
export function rootVariables(root: Root): Record<string, string> {
	const variables: Record<string, string> = {};
	root.walkRules(":root", (rule) => {
		rule.walkDecls(/^--/, (decl) => {
			variables[decl.prop] = decl.value;
		});
	});
	return variables;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const isDeclaration = (node: ChildNode): node is Declaration => node.type === "decl";

/** The values a rule or at-rule declares itself, by property, without its nested rules'. */
export type PropertyValues = Record<string, string>;

/** The declarations `container` holds itself, by property; a nested rule's are not among them. */
export function ownDeclarations(container: Container): PropertyValues {
	const values: PropertyValues = {};
	for (const node of container.nodes ?? []) {
		if (node.type === "decl") values[node.prop] = node.value;
	}
	return values;
}

/**
 * The declarations of the rules `selector` names outside any at-rule, by
 * property; a later rule's value wins, as it does on the page.
 */
export function declarationsOf(root: Root, selector: string): PropertyValues {
	const values: PropertyValues = {};
	root.walkRules(selector, (rule) => {
		if (rule.parent?.type === "atrule") return;
		Object.assign(values, ownDeclarations(rule));
	});
	return values;
}

/**
 * The declarations of the first rule `selector` is, at any depth, that holds
 * no block of its own, each as the printer writes it, space-separated — or ""
 * when there is none.
 */
export function ruleBody(css: string, selector: string): string {
	const flat = rulesIn(readCSS(css)).find(
		(rule) => normal(rule.selector) === selector && rule.nodes.every(isDeclaration),
	);
	return flat === undefined ? "" : flat.nodes.filter(isDeclaration).map(printed).join(" ");
}

/**
 * The text of the top-level rule `selector` is, from its selector through the
 * brace that closes it, as the stylesheet holds it — or null when there is
 * none. {@link ruleBody} is the flat body of a rule; this is the whole of one
 * with blocks nested in it.
 */
export function ruleIn(css: string, selector: string): string | null {
	const rule = readCSS(css).nodes.find(
		(node): node is Rule => node.type === "rule" && normal(node.selector) === selector,
	);
	return rule === undefined ? null : rule.toString();
}

/**
 * A rule as what it says rather than how it is spaced: the at-rules wrapped
 * around it, outermost first, its selector, and its own declarations as the
 * printer writes them.
 */
export interface RuleShape {
	readonly wrappers: readonly string[];
	readonly selector: string;
	readonly declarations: readonly string[];
}

/** Every rule in `css`, at any depth, as a {@link RuleShape}. */
export function ruleShapes(css: string): RuleShape[] {
	return rulesIn(readCSS(css)).map((rule) => {
		const wrappers: string[] = [];
		for (let node = rule.parent; node !== undefined && node.type === "atrule"; node = node.parent) {
			const at = node as AtRule;
			wrappers.unshift(normal(`@${at.name}${at.raws.afterName ?? " "}${at.params}`));
		}
		return {
			wrappers,
			selector: normal(rule.selector),
			declarations: rule.nodes.filter(isDeclaration).map(printed),
		};
	});
}

/** What turned motion down for a rule: the app's attribute, or the system's query. */
export type ReducedMotionTrigger = "attribute" | "media";

/**
 * What a rule applies only under, when it applies only when motion is turned
 * down: by the app, under `data-reduced-motion="true"`, or by the system,
 * inside a `prefers-reduced-motion: reduce` query — on the rule itself or on
 * any rule or at-rule it is nested in, the nearest first, since a compiled
 * control nests `& *` under the attribute's rule. `null` for a rule that
 * applies whatever the motion.
 */
export function underReducedMotion(rule: Rule): ReducedMotionTrigger | null {
	for (let node: Node | undefined = rule; node !== undefined; node = node.parent) {
		if (node.type === "rule" && (node as Rule).selector.includes('data-reduced-motion="true"')) {
			return "attribute";
		}
		if (
			node.type === "atrule" &&
			(node as AtRule).name === "media" &&
			/prefers-reduced-motion:\s*reduce/.test((node as AtRule).params)
		) {
			return "media";
		}
	}
	return null;
}

/** The rules nested directly in a rule, by their selector; `rule` names the one a test needs. */
export class NestedRules extends Map<string, Rule> {
	/** The nested rule `selector` names, which throws, naming it, when the rule holds none. */
	rule(selector: string): Rule {
		const found = this.get(selector);
		if (found === undefined) {
			throw new Error(`No nested ${selector}; the rule holds ${[...this.keys()].join(" | ")}.`);
		}
		return found;
	}
}

/** The rules nested directly in `rule`, by their selector ({@link normal}). */
export function nestedRules(rule: Container): NestedRules {
	const rules = new NestedRules();
	for (const node of rule.nodes ?? []) {
		if (node.type === "rule") rules.set(normal(node.selector), node);
	}
	return rules;
}

/** The at-rule nested directly in `rule` whose prelude is `params` ({@link normal}), which throws when there is none. */
export function nestedAtRule(rule: Container, params: string): AtRule {
	const found = (rule.nodes ?? []).find(
		(node: ChildNode): node is AtRule => node.type === "atrule" && normal(node.params) === params,
	);
	if (!found) throw new Error(`No nested at-rule ${params}.`);
	return found;
}

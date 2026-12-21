/**
 * What a compile wrote, read back the one way every suite reads it: parsed
 * (PostCSS, the parser the plugin runs inside), so a brace in a string or a
 * comment is text, a nested block is a block, and a reader answers the same
 * however the printer spaced the stylesheet. A reader that hands text back
 * prints it through the engine's own printer (src/css/print.ts), so the two
 * cannot disagree on how a declaration reads.
 *
 * Every reader is a question asked of one model, {@link readRules}: each rule
 * at any depth, keyed by its selector with the whitespace collapsed
 * ({@link normal}), with the at-rules around it and its own declarations. A
 * reader takes the stylesheet as text or parsed ({@link CSSInput}). A rule is
 * found by its selector ({@link rulesOn}) or by the class it is for
 * ({@link rulesFor}, `hasRuleFor`), never by a substring of the text.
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
import { expect } from "vitest";
import { hasRuleFor } from "../../../scripts/lib/class-rule.mjs";
import { declarationText, printDeclaration } from "../../../src/css/print.js";

/** A stylesheet as a reader takes it: its text, or the root a test already parsed. */
export type CSSInput = string | Root;

/** `css`, parsed. */
export function readCSS(css: CSSInput): Root {
	return typeof css === "string" ? postcss.parse(css) : css;
}

/** One selector or prelude, its whitespace collapsed: the key every reader matches a selector by. */
export const normal = (selector: string): string =>
	selector.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

/**
 * `css` with every run of whitespace one space and a block's optional last `;`
 * dropped: for comparing two whole texts however the printer spaced them. A
 * selector is matched by {@link normal}, never by this.
 */
export function collapse(css: string): string {
	return css.replace(/\s+/g, " ").replace(/; \}/g, " }").trim();
}

/** A declaration as the printer writes it: `prop: value;`. */
function printed({ prop, value, important }: Declaration): string {
	return printDeclaration(prop, value, important);
}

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

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

/**
 * A rule as what it says rather than how it is spaced: the at-rules wrapped
 * directly around it, outermost first, its selector ({@link normal}), and its
 * own declarations as the printer writes them.
 */
export interface RuleShape {
	readonly wrappers: readonly string[];
	readonly selector: string;
	readonly declarations: readonly string[];
}

/** A rule, read: its {@link RuleShape}, and the rest of what a reader asks of it. */
export interface ReadRule extends RuleShape {
	/** The rule itself. */
	readonly node: Rule;
	/** Its own declarations by property, the later of two winning, as on the page. */
	readonly own: PropertyValues;
	/** Whether it holds no block of its own: no nested rule or at-rule. */
	readonly flat: boolean;
	/** Whether it sits at the top of the stylesheet. */
	readonly top: boolean;
}

/** The at-rules wrapped directly around `rule`, outermost first, each prelude {@link normal}. */
function wrappersOf(rule: Rule): string[] {
	const wrappers: string[] = [];
	for (let node = rule.parent; node !== undefined && node.type === "atrule"; node = node.parent) {
		const at = node as AtRule;
		wrappers.unshift(normal(`@${at.name}${at.raws.afterName ?? " "}${at.params}`));
	}
	return wrappers;
}

/** Every rule of `css`, at any depth, in document order, read once. */
export function readRules(css: CSSInput): ReadRule[] {
	const rules: ReadRule[] = [];
	readCSS(css).walkRules((node) => {
		const declarations = node.nodes.filter(isDeclaration);
		rules.push({
			node,
			wrappers: wrappersOf(node),
			selector: normal(node.selector),
			declarations: declarations.map(printed),
			own: ownDeclarations(node),
			flat: node.nodes.every((child) => child.type === "decl" || child.type === "comment"),
			top: node.parent?.type === "root",
		});
	});
	return rules;
}

/** The selectors of a rule's list, each {@link normal}. */
const selectorsOf = ({ node }: ReadRule): string[] => node.selectors.map(normal);

// ---------------------------------------------------------------------------
// The kind a compile wrote
// ---------------------------------------------------------------------------

/** Whether `rule` is preflight's first: `*, ::before, ::after` setting `box-sizing: border-box`. */
function isPreflight(rule: ReadRule): boolean {
	// `*::before` or `::before`, with one colon or two.
	const list = selectorsOf(rule)
		.map((s) => s.replace(/^\*(?=:)/, "").replace("::", ":"))
		.join(", ");
	if (list !== "*, :before, :after") return false;
	const first = rule.node.nodes.find(isDeclaration);
	return first?.prop === "box-sizing" && first.value === "border-box";
}

/**
 * Whether `rule` is on `:root` itself — `:root` among its selectors, at any
 * depth — and not `:where(:root)`, whose specificity is zero.
 */
const isOnRoot = (rule: ReadRule): boolean => selectorsOf(rule).includes(":root");

/** How many preflights `css` carries: one in a bundle with one entry, and none without one. */
export function preflightsIn(css: CSSInput): number {
	return readRules(css).filter(isPreflight).length;
}

/** How many rules on a bare `:root` `css` carries: one per entry compile, none in a referencing one. */
export function rootBlocksIn(css: CSSInput): number {
	return readRules(css).filter(isOnRoot).length;
}

/**
 * What one stylesheet's compile wrote it as: `"entry"` with preflight and a bare
 * `:root`, `"referencing"` with neither. Output that has one and not the other
 * is no compile either kind makes, and throws; so does a second preflight. Read
 * it off a compile with preflight on — `@preflight off` takes the entry's marker
 * away.
 */
export function compiledAs(css: CSSInput): "entry" | "referencing" {
	const rules = readRules(css);
	const preflights = rules.filter(isPreflight).length;
	const root = rules.some(isOnRoot);
	if (preflights > 1) throw new Error(`The output carries ${preflights} preflights.`);
	if (preflights === 1 && root) return "entry";
	if (preflights === 0 && !root) return "referencing";
	throw new Error(
		preflights === 1
			? "The output carries preflight but no `:root`: neither an entry nor a referencing stylesheet."
			: "The output carries a bare `:root` but no preflight: neither an entry nor a referencing stylesheet.",
	);
}

/**
 * Where the last of preflight's heading resets starts in `css`, or -1 when it
 * holds none: an author's own heading rule placed before it loses to the reset.
 */
export function lastResetHeadings(css: CSSInput): number {
	const resets = readRules(css).filter((rule) => rule.selector === "h1, h2, h3, h4, h5, h6");
	return resets.at(-1)?.node.source?.start?.offset ?? -1;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** The `:where(:root)` block a referencing stylesheet writes for the tokens its rules read. */
const isTokenLayer = (rule: ReadRule): boolean => rule.selector === ":where(:root)";

/**
 * Every value `css`'s rules declare for `--<name>`, in order, at any depth.
 * With `tokenLayer: false`, the `:where(:root)` blocks a referencing
 * stylesheet writes are left out: at zero specificity, for a token the entry's
 * own compile never used, such a block fills a hole and loses to everything,
 * so it is no second answer for the token.
 */
export function declared(
	css: CSSInput,
	name: string,
	{ tokenLayer = true }: { readonly tokenLayer?: boolean } = {},
): string[] {
	return readRules(css)
		.filter((rule) => tokenLayer || !isTokenLayer(rule))
		.flatMap(({ node }) =>
			node.nodes
				.filter(isDeclaration)
				.flatMap((decl) => (decl.prop === `--${name}` ? [decl.value] : [])),
		);
}

/** How many `:where(:root)` blocks `css` carries: one per referencing compile whose rules read a token. */
export function tokenLayersIn(css: CSSInput): number {
	return readRules(css).filter(isTokenLayer).length;
}

/**
 * The declarations of the `:where(:root)` block a referencing stylesheet wrote,
 * each as the printer writes it (`--name: value;`), or none when it wrote no
 * block.
 */
export function tokenLayer(css: CSSInput): string[] {
	return [...(readRules(css).find(isTokenLayer)?.declarations ?? [])];
}

/** The custom properties a bare `:root` declares, wherever the block is, the later value winning. */
export function rootVariables(css: CSSInput): PropertyValues {
	const variables: PropertyValues = {};
	for (const { own } of readRules(css).filter(isOnRoot)) {
		for (const [prop, value] of Object.entries(own)) {
			if (prop.startsWith("--")) variables[prop] = value;
		}
	}
	return variables;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** Every rule on `selector` ({@link normal}), at any depth, in document order. */
export function rulesOn(css: CSSInput, selector: string): ReadRule[] {
	const key = normal(selector);
	return readRules(css).filter((rule) => rule.selector === key);
}

/**
 * Every rule whose selector names the class `cls`, at any depth, in document
 * order: wherever the class sits in the selector (`hasRuleFor`,
 * scripts/lib/class-rule.mjs), and never a longer class it is a prefix of.
 */
export function rulesFor(css: CSSInput, cls: string): ReadRule[] {
	return readRules(css).filter(({ selector }) => hasRuleFor(selector, cls));
}

/** The classes of `classes` that `css` has a rule for ({@link rulesFor}), in order. */
function ruled(css: CSSInput, classes: readonly string[]): string[] {
	const selectors = readRules(css).map(({ selector }) => selector);
	return classes.filter((cls) => selectors.some((selector) => hasRuleFor(selector, cls)));
}

/** That `css` has a rule for each of `classes`, failing with every class it has none for. */
export function expectRules(css: CSSInput, classes: readonly string[]): void {
	const found = new Set(ruled(css, classes));
	expect(
		classes.filter((cls) => !found.has(cls)),
		"no rule for",
	).toEqual([]);
}

/** That `css` has a rule for none of `classes`, failing with every class it has one for. */
export function expectNoRules(css: CSSInput, classes: readonly string[]): void {
	expect(ruled(css, classes), "a rule for").toEqual([]);
}

/**
 * The declarations of the rules `selector` names outside any at-rule, by
 * property; a later rule's value wins, as it does on the page.
 */
export function declarationsOf(css: CSSInput, selector: string): PropertyValues {
	const key = normal(selector);
	return Object.assign(
		{},
		...readRules(css)
			.filter((rule) => rule.selector === key && rule.node.parent?.type !== "atrule")
			.map(({ own }) => own),
	);
}

/**
 * The declarations of the first rule `selector` is, at any depth, that holds
 * no block of its own, each as the printer writes it, space-separated — or ""
 * when there is none.
 */
export function ruleBody(css: CSSInput, selector: string): string {
	const key = normal(selector);
	const flat = readRules(css).find((rule) => rule.selector === key && rule.flat);
	return flat?.declarations.join(" ") ?? "";
}

/**
 * The text of the top-level rule `selector` is, from its selector through the
 * brace that closes it, as the stylesheet holds it — or null when there is
 * none. {@link ruleBody} is the flat body of a rule; this is the whole of one
 * with blocks nested in it.
 */
export function ruleIn(css: CSSInput, selector: string): string | null {
	const key = normal(selector);
	return (
		readRules(css)
			.find((rule) => rule.top && rule.selector === key)
			?.node.toString() ?? null
	);
}

/** Every rule in `css`, at any depth, as a {@link RuleShape} and nothing besides. */
export function ruleShapes(css: CSSInput): RuleShape[] {
	return readRules(css).map(({ wrappers, selector, declarations }) => ({
		wrappers,
		selector,
		declarations,
	}));
}

/** Every at-rule `@<name>` of `css`, at any depth, in document order. */
export function atRules(css: CSSInput, name: string): AtRule[] {
	const found: AtRule[] = [];
	readCSS(css).walkAtRules(name, (rule) => {
		found.push(rule);
	});
	return found;
}

/** The names of the `@keyframes` blocks `css` holds, in order, one per block. */
export function keyframesIn(css: CSSInput): string[] {
	return atRules(css, "keyframes").map(({ params }) => params);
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

// ---------------------------------------------------------------------------
// Nested blocks
// ---------------------------------------------------------------------------

/**
 * The rules nested directly in a rule, in order, each by its selector
 * ({@link normal}) — a selector nested twice is there twice, as the cascade
 * sees it. Iterated, it is `[selector, rule]` pairs; {@link NestedRules.rule}
 * names the one a test needs.
 */
export class NestedRules implements Iterable<[string, Rule]> {
	readonly #entries: readonly [string, Rule][];

	constructor(entries: readonly [string, Rule][]) {
		this.#entries = entries;
	}

	/** How many rules are nested, a repeated selector each time. */
	get size(): number {
		return this.#entries.length;
	}

	/** The selectors, in order, a repeated one each time. */
	keys(): IterableIterator<string> {
		return this.#entries.map(([selector]) => selector)[Symbol.iterator]();
	}

	/** The rules, in order. */
	values(): IterableIterator<Rule> {
		return this.#entries.map(([, rule]) => rule)[Symbol.iterator]();
	}

	/** Each rule with its selector, in order. */
	entries(): IterableIterator<[string, Rule]> {
		return this.#entries
			.map(([selector, rule]): [string, Rule] => [selector, rule])
			[Symbol.iterator]();
	}

	[Symbol.iterator](): IterableIterator<[string, Rule]> {
		return this.entries();
	}

	/** Whether a rule is nested under `selector`. */
	has(selector: string): boolean {
		return this.#entries.some(([nested]) => nested === normal(selector));
	}

	/**
	 * The nested rule `selector` names. Throws, naming what the rule holds, for
	 * a selector it holds none of — and for one it holds twice, where a lookup
	 * by selector would answer one of them without saying so.
	 */
	rule(selector: string): Rule {
		const key = normal(selector);
		const found = this.#entries.filter(([nested]) => nested === key);
		if (found.length === 1) return found[0][1];
		const held = this.#entries.map(([nested]) => nested).join(" | ");
		throw new Error(
			found.length === 0
				? `No nested ${key}; the rule holds ${held}.`
				: `${found.length} nested ${key}; read them in order. The rule holds ${held}.`,
		);
	}
}

/** The rules nested directly in `rule`, in order ({@link NestedRules}). */
export function nestedRules(rule: Container): NestedRules {
	return new NestedRules(
		(rule.nodes ?? []).flatMap((node): [string, Rule][] =>
			node.type === "rule" ? [[normal(node.selector), node]] : [],
		),
	);
}

/** The at-rule nested directly in `rule` whose prelude is `params` ({@link normal}), which throws when there is none. */
export function nestedAtRule(rule: Container, params: string): AtRule {
	const key = normal(params);
	const found = (rule.nodes ?? []).find(
		(node: ChildNode): node is AtRule => node.type === "atrule" && normal(node.params) === key,
	);
	if (!found) throw new Error(`No nested at-rule ${params}.`);
	return found;
}

/**
 * One declaration as it applies once CSS nesting is resolved: the at-rules
 * around it, outermost first, each {@link normal}; the selector it applies
 * under; and the declaration as `declarationText` writes it (`name: value`).
 */
export interface PlacedDeclaration {
	readonly wrappers: readonly string[];
	readonly selector: string;
	readonly declaration: string;
}

/**
 * Every declaration of `css`, in document order, with CSS nesting resolved: a
 * nested rule's `&` is its parent's selector, and a nested rule with no `&` is a
 * descendant of it. `subject` — the element a class or a rule styles — is
 * written `&` in what comes back, so one class compiled on two surfaces under
 * two selectors reads the same. Selectors and preludes are matched as every
 * reader matches them ({@link normal}). The composition is this reader's own,
 * not the cascade's (src/cascade/selectors.ts): it is an oracle for what the
 * compiler nests, so it shares nothing with what it checks.
 */
export function placedDeclarations(css: CSSInput, subject?: string): PlacedDeclaration[] {
	const placed: PlacedDeclaration[] = [];
	const visit = (
		container: Container,
		selector: string | null,
		wrappers: readonly string[],
	): void => {
		for (const node of container.nodes ?? []) {
			if (node.type === "decl" && selector !== null) {
				placed.push({
					wrappers,
					selector: subject === undefined ? selector : selector.replaceAll(subject, "&"),
					declaration: declarationText(node.prop, node.value, node.important),
				});
			} else if (node.type === "rule") {
				const own = normal(node.selector);
				const full =
					selector === null
						? own
						: own.includes("&")
							? own.replaceAll("&", selector)
							: `${selector} ${own}`;
				visit(node, full, wrappers);
			} else if (node.type === "atrule") {
				visit(node, selector, [...wrappers, normal(`@${node.name} ${node.params}`)]);
			}
		}
	};
	visit(readCSS(css), null, []);
	return placed;
}

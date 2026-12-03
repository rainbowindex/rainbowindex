/**
 * The origin each candidate of the editor's reading carries
 * (`extractClassCandidates`, scanner/class-extraction.ts), which is what the
 * editor and the lint rules act on: `attribute`, `helper` and `safelist` are
 * classes a person wrote, `expression` a literal of code a class site holds,
 * and `plain` a token only the whole-file scan read: a literal, a comment, prose
 * or an object key. Its tokens can sit inside helper and attribute spans, so
 * position alone certifies nothing: only a token a context-aware collector
 * produced inherits a certain origin.
 *
 * One table, a row per file: the origin each named value carries in it, and
 * `absent` where no candidate has the value — code, a tag, a variant config's
 * structure, or a word nothing read. What a config leaves out is
 * candidate-pruning.test.ts's; a row here names one only to say what its
 * neighbours are. Every row also holds that a value with no authored origin is
 * not among the file's `authoredCandidates`, and each row is read through
 * `originsAt`, so it proves the value parity and the span contract as well
 * (helpers/candidates.ts).
 */

import { expect, test } from "vitest";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import {
	CLASS_HELPER_NAMES,
	CLASS_MAP_HELPER_NAMES,
	VARIANT_HELPER_NAMES,
} from "../../src/scanner/helper-names.js";
import type { CandidateOrigin } from "../../src/scanner/sinks.js";
import { BINDINGS, DIALECTS, HELPERS, type OriginAt, originsAt } from "../helpers/candidates.js";
import { rows } from "../helpers/rows.js";

interface Row {
	readonly case: string;
	/** The file's path: none for a file read with no type. */
	readonly path?: string;
	readonly content: string;
	/** The origin each named value carries, as `originsAt` answers it. */
	readonly origins: Readonly<Record<string, OriginAt>>;
	/** The helper each named class is read as an argument of, where the row is about it. */
	readonly helpers?: Readonly<Record<string, string>>;
}

const AUTHORED: ReadonlySet<OriginAt> = new Set<CandidateOrigin>([
	"attribute",
	"helper",
	"safelist",
]);
const authoredOrigin = (at: OriginAt): boolean =>
	typeof at === "string" ? AUTHORED.has(at) : at.some((origin) => AUTHORED.has(origin));

const ROWS: readonly Row[] = [
	// A class site in every dialect, the way the dialect writes one.
	...Object.entries(DIALECTS).map(
		([name, { path, classList, origin }]): Row => ({
			case: `a class list in .${name}`,
			path,
			content: classList("flex px-2"),
			origins: { flex: origin, "px-2": origin },
		}),
	),
	// A quoted `class=` is a class attribute whatever the file, JSX included.
	...Object.entries(DIALECTS).map(
		([name, { path }]): Row => ({
			case: `a quoted class attribute in .${name}`,
			path,
			content: `<div class="flex px-2"></div>`,
			origins: { flex: "attribute", "px-2": "attribute" },
		}),
	),
	...(["html", "vue", "svelte", "astro", "md"] as const).map(
		(name): Row => ({
			case: `a bare unquoted class attribute in .${name}`,
			path: DIALECTS[name].path,
			content: "<div class=flex></div>",
			origins: { flex: "attribute" },
		}),
	),
	{
		case: "a component's className, which the attribute collector reads over the scan's token",
		path: "a.tsx",
		content: `<Btn className="flex px-2" />`,
		origins: { flex: "attribute", "px-2": "attribute", Btn: "absent" },
	},
	{
		// The call is walked with the file's JSX elements (regions.ts): the
		// apostrophe in the element's text is text, and opens no string that runs
		// on past the call's `)`.
		case: "a helper call holding a JSX element whose text has an apostrophe",
		path: "a.tsx",
		content: `const a = cn("p-2", on && <span>Don't</span>, "m-4");`,
		origins: { "p-2": "helper", "m-4": "helper" },
		helpers: { "p-2": "cn", "m-4": "cn" },
	},
	{
		case: "a className bracket holding a JSX element whose text has an apostrophe",
		path: "a.tsx",
		content: `<div className={cn("p-2", on && <i>Don't</i>, "m-4")} />`,
		origins: { "p-2": "helper", "m-4": "helper" },
	},
	{
		case: "a brace group in a quoted attribute, which is no class",
		path: "a.html",
		content: `<div class="hover:{px-2 py-1} flex"></div>`,
		origins: {
			"hover:px-2": "absent",
			"px-2": "absent",
			flex: "attribute",
			hover: "absent",
		},
	},

	// Helper calls.
	{
		case: "a helper call's arguments, and the helper's name",
		path: "a.ts",
		content: `const c = clsx("items-center", cond && "gap-4");`,
		origins: { "items-center": "helper", "gap-4": "helper", cond: "absent" },
		helpers: { "items-center": "clsx", "gap-4": "clsx" },
	},
	{
		case: "a plain class string, which an assignment does not make an operand",
		path: "a.tsx",
		content: `const a = ri("p-2");`,
		origins: { "p-2": "helper" },
	},
	{
		case: "a typo, which is still a class the author wrote",
		path: "a.tsx",
		content: `const a = clsx("p-2", "rouded-lg");`,
		origins: { "p-2": "helper", "rouded-lg": "helper" },
	},
	{
		case: "a bare identifier in a helper call inside a className expression",
		path: "a.tsx",
		content: `<svg className={ri(mode == "default" ? "fill-[#fff]" : "fill-white")} />`,
		origins: {
			mode: "absent",
			default: "expression",
			"fill-[#fff]": "helper",
			"fill-white": "helper",
		},
		helpers: { "fill-white": "ri" },
	},
	{
		case: "identifiers in conditional and interpolated arguments",
		path: "a.tsx",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: "const a = ri(cond && `p-2 ${size}`);",
		origins: { cond: "absent", size: "absent", "p-2": "helper" },
	},
	{
		case: "a template's interpolated values, which are classes like its text",
		path: "App.tsx",
		// The key pass read the interpolation and took `flex` for an object key;
		// the literal pass skipped it; so `flex` was the helper's and `grid` was
		// the whole-file scan's.
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: 'cn(`p-2 ${on ? "flex" : "grid"}`);\n',
		origins: { "p-2": "helper", flex: "helper", grid: "helper", on: "absent" },
	},
	{
		case: "an apostrophe in a comment, which opens no string",
		path: "App.tsx",
		// The literal pass read quotes by hand and knew no comments, so `it's`
		// opened a string running to the next quote: `s`, `the` and `base` came
		// back as classes the helper wrote, and the editor flagged each one.
		content: `cn("p-2", // it's the base\n "m-4");\n`,
		origins: { "p-2": "helper", "m-4": "helper", s: "plain", the: "plain", base: "plain" },
	},
	{
		case: "an object's keys in code, inside a template's interpolation too",
		path: "a.tsx",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: 'const a = cn({ flex: on, "p-4": wide }, `gap-2 ${cn({ grid: dense })}`);',
		origins: { flex: "helper", "p-4": "helper", "gap-2": "helper", grid: "helper", on: "absent" },
	},
	{
		case: "a key-shaped word in a comment, which is no key",
		path: "a.tsx",
		content: "const a = cn({ /* hover: see #12 */ flex: on });",
		origins: { flex: "helper", hover: "plain" },
	},
	// An identifier beside a class site is code, whatever the site's name.
	{
		case: "a TypeScript type after a className key",
		path: "a.tsx",
		content: "interface Props { className: string; label: number }",
		origins: { string: "absent" },
	},
	{
		case: "an identifier assigned to a className key",
		path: "a.tsx",
		content: "const o = { className: active };",
		origins: { active: "absent" },
	},
	{
		case: "a call assigned to a className variable",
		path: "a.tsx",
		content: "const className = getClass(props);",
		origins: { props: "absent" },
	},
	{
		case: "a destructured className",
		path: "a.tsx",
		content: "function F({ className: cls }) { return 1; }",
		origins: { cls: "absent" },
	},
	{
		case: "a ternary's consequent, which a colon follows as it follows a key",
		path: "a.tsx",
		content: "cn(on ? primary : secondary);",
		origins: { primary: "absent", secondary: "absent" },
	},
	{
		case: "a member a ternary reads, which is no key either",
		path: "a.tsx",
		content: "cn(on ? theme.card : other);",
		origins: { card: "absent", other: "absent" },
	},
	// A string used as a computed member key names a property, not a class: it
	// is a string of code, as an equality operand is, in every helper and site.
	{
		case: "a computed member key beside a class",
		path: "a.tsx",
		content: `<div className={cn("p-4", styles["my class"])} />`,
		origins: { "p-4": "helper", my: "expression" },
	},
	{
		case: "a template literal as a computed member key",
		path: "a.tsx",
		content: "const a = cn(`p-4`, styles[`my-card`]);",
		origins: { "p-4": "helper", "my-card": "expression" },
	},
	...["clsx", "twMerge"].map(
		(helper): Row => ({
			case: `a computed member key in ${helper}()`,
			path: "a.ts",
			content: `const a = ${helper}("p-4", styles["card-title"]);`,
			origins: { "p-4": "helper", "card-title": "expression" },
		}),
	),
	{
		case: "computed member keys in a cva call's base and its config",
		path: "a.ts",
		content: `const v = cva(styles["root"], { variants: { size: { sm: styles["card-sm"] } } });`,
		origins: { root: "expression", "card-sm": "expression", size: "absent", sm: "absent" },
	},
	{
		case: "an optional computed member key, and one a ternary chooses",
		path: "a.ts",
		content: `const a = cn("p-4", theme?.["accent"], sizes[big ? "lg" : "md"]);`,
		origins: { "p-4": "helper", accent: "expression", lg: "expression", md: "expression" },
	},
	{
		case: "a computed member key as a whole className",
		path: "a.tsx",
		content: `<div className={styles["card-title"]} />`,
		origins: { "card-title": "expression" },
	},
	{
		case: "an array of classes, which is no member access",
		path: "a.ts",
		content: `const a = cn(["p-2", on && "flex"], on && ["gap-2"]);`,
		origins: { "p-2": "helper", flex: "helper", "gap-2": "helper" },
	},

	// An equality operand is a string of code, not a class.
	{
		case: "an equality operand",
		path: "a.tsx",
		content: `const a = ri(mode === "default" && "p-2");`,
		origins: { mode: "absent", default: "expression", "p-2": "helper" },
	},
	{
		case: "an equality operand on the left",
		path: "a.tsx",
		content: `const a = ri("flex" !== mode && "p-2");`,
		origins: { flex: "expression", mode: "absent", "p-2": "helper" },
	},
	{
		case: "an equality operand in an interpolation",
		path: "App.tsx",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: 'cn(`p-2 ${mode === "default" ? "flex" : ""}`);\n',
		origins: { "p-2": "helper", default: "expression", flex: "helper" },
	},
	// Svelte puts code inside the quoted value, so the attribute is a class list
	// and an expression: `p-2` and `flex` are classes, `default` is a JavaScript
	// string. Reporting `default` as authored made the extension call it an
	// unknown class and offer to rewrite the JS literal.
	...[
		`<div class="p-2 {mode === 'default' ? 'flex' : ''}"></div>`,
		`<div class="p-2 {'default' === mode ? 'flex' : ''}"></div>`,
	].map(
		(content): Row => ({
			case: `an equality operand in a Svelte class attribute: ${content}`,
			path: "a.svelte",
			content,
			origins: { "p-2": "attribute", default: "expression", flex: "attribute" },
		}),
	),
	{
		case: "a hyphenated equality operand in a Svelte class attribute",
		path: "a.svelte",
		content: `<div class="p-2 {variant !== 'ghost-outline' ? 'flex' : ''}"></div>`,
		origins: { "p-2": "attribute", "ghost-outline": "expression", flex: "attribute" },
	},
	// And the code around those strings is code: an identifier in the braces is
	// no class an author wrote, nor is a brace a variant group there.
	{
		case: "an identifier in a Svelte class attribute's expression",
		path: "a.svelte",
		content: `<div class="p-2 {mode === 'a' ? 'flex' : 'grid'}"></div>`,
		origins: {
			"p-2": "attribute",
			mode: "absent",
			a: "expression",
			flex: "attribute",
			grid: "attribute",
		},
	},
	{
		case: "a Svelte class attribute's text on both sides of its expression",
		path: "a.svelte",
		content: `<div class="p-2 {on ? 'flex' : 'grid'} gap-1"></div>`,
		origins: {
			"p-2": "attribute",
			on: "absent",
			flex: "attribute",
			grid: "attribute",
			"gap-1": "attribute",
		},
	},
	{
		// A word an expression runs into is a class only the running code
		// completes, and `hover:{extra}` is one with a prefix on it. The whole-file
		// scan reads past it, as it reads past any brace a prefix runs into.
		case: "a Svelte class attribute's words that run into an expression",
		path: "a.svelte",
		content: `<div class="p-2 hover:{extra} btn-{variant}"></div>`,
		origins: {
			"p-2": "attribute",
			"hover:extra": "absent",
			extra: "absent",
			hover: "absent",
			"btn-": "plain",
			variant: "absent",
		},
	},
	{
		case: "a Svelte class attribute's expression holding an object and a template",
		path: "a.svelte",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: "<div class=\"p-2 {{ wide: on }.wide ? `m-1 ${size}` : ''}\"></div>",
		origins: { "p-2": "attribute", "m-1": "attribute", wide: "plain", size: "absent" },
	},
	{
		// The expression ends where the file's regions end it: a `}` closes it past
		// a `(` that never closed, so the text after it is the class list's again.
		case: "a Svelte class attribute's expression with a call it never closes",
		path: "a.svelte",
		content: `<div class="p-2 {f(} gap-1"></div>`,
		origins: { "p-2": "attribute", "gap-1": "attribute" },
	},

	// A class binding: its literals are classes, its identifiers are not.
	...BINDINGS.map(
		({ path, content, classes, code }): Row => ({
			case: `a class binding: ${content}`,
			path,
			content,
			origins: { ...Object.fromEntries(classes.map((value) => [value, "attribute"])), ...code },
		}),
	),

	// A variant config: its classes are the helper's, its structure no class.
	{
		case: "a cva config's base and variant classes, and the helper's name",
		path: "a.ts",
		content: `const v = cva("inline-flex", { variants: { s: { sm: "px-2" } } });`,
		origins: { "inline-flex": "helper", "px-2": "helper", s: "absent", sm: "absent" },
		helpers: { "inline-flex": "cva", "px-2": "cva" },
	},
	{
		case: "a cva config in a .tsx file",
		path: "a.tsx",
		content: `const v = cva("flex", { variants: { size: { lg: "px-8" } } });`,
		origins: { flex: "helper", "px-8": "helper", size: "absent", lg: "absent" },
	},
	{
		// The written class carries the helper origin, and the key of the same name
		// before it is structure, as a key only named is.
		case: "a variant key the config also writes as a class",
		path: "a.ts",
		content: `const v = cva("p-2", { variants: { hidden: { true: "hidden" }, layout: { flex: "flex gap-2" } } });`,
		origins: {
			hidden: "helper",
			flex: "helper",
			"gap-2": "helper",
			layout: "absent",
			true: "absent",
		},
	},
	{
		// `cn({ flex: on })` writes `flex` as an object key, not a quoted literal.
		case: "a variant key the config writes through a nested helper's object syntax",
		path: "a.ts",
		content: `const v = cva({ variants: { flex: { true: cn({ flex: on }) } } });`,
		origins: { flex: "helper", true: "absent", variants: "absent" },
	},
	{
		case: "a quoted variant key, which is still structure",
		path: "a.ts",
		content: `const v = cva("p-2", { variants: { size: { sm: "h-8", "icon-sm": "size-8" } } });`,
		origins: { "icon-sm": "absent", "size-8": "helper" },
	},
	{
		case: "tv's slot maps: slot names are structure, their values classes",
		path: "a.ts",
		content: `const v = tv({ slots: { root: "flex", icon: "size-4" }, variants: { size: { sm: { root: "p-1", icon: "size-3" } } }, compoundVariants: [{ size: "sm", class: { root: "gap-1" } }] });`,
		origins: {
			flex: "helper",
			"size-4": "helper",
			"p-1": "helper",
			"size-3": "helper",
			"gap-1": "helper",
			root: "absent",
			icon: "absent",
			size: "absent",
			sm: "absent",
			slots: "absent",
			variants: "absent",
			compoundVariants: "absent",
		},
	},
	{
		// The variants object used to be read as one expression whose keys were
		// all structure, so `flex` inside `cn({ flex: on })` was a key to prune.
		case: "a class list value that is a helper call",
		path: "a.ts",
		content: `const v = cva("p-2", { variants: { layout: { row: cn({ flex: on }, "gap-2") } } });`,
		origins: { flex: "helper", "gap-2": "helper", layout: "absent", row: "absent" },
	},

	// What the whole-file scan reads, once its code and tags are blanked: a rule
	// nobody wrote does not come from a variable, a prop or an attribute's name.
	{
		case: "a variable, a keyword and a call",
		path: "a.ts",
		content: "const resize = new ResizeObserver(notify);",
		origins: { resize: "absent", const: "absent", new: "absent", notify: "absent" },
	},
	{
		case: "a JSX prop and an attribute's name",
		path: "a.tsx",
		content: `const a = <Table sticky data-size="sm" hidden />;`,
		origins: { sticky: "absent", "data-size": "absent", hidden: "absent", sm: "plain" },
	},
	{
		case: "a markup attribute's name",
		path: "a.html",
		content: `<div hidden data-size="sm"></div>`,
		origins: { hidden: "absent", "data-size": "absent", sm: "plain" },
	},
	{
		case: "a word a helper's reader leaves out of the code it reads",
		path: "a.tsx",
		content: `const a = cn(sticky, fixed && "p-2", absolute.relative);`,
		origins: { sticky: "absent", fixed: "absent", absolute: "absent", relative: "absent" },
	},
	{
		case: "a literal, a comment and prose, which are read",
		path: "a.tsx",
		content: `// grid\nconst a = "flex";\nconst b = <p className="p-2"> hidden </p>;`,
		origins: { grid: "plain", flex: "plain", hidden: "plain", "p-2": "attribute" },
	},
	{
		// The punctuation around a word stays, so what touches it reads as it did.
		case: "a word that touches markup or an expression, which no token starts in",
		path: "a.tsx",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		content: "const a = <p>flex</p>; const b = `${c}grid`; const d = /hidden/.test(e);",
		origins: { flex: "absent", grid: "absent", hidden: "absent" },
	},
	{
		case: "a computed member key outside every site, which names a property",
		path: "a.ts",
		content: `const a = styles["flex"];\nconst b = rest["aria-invalid"];`,
		origins: { flex: "absent", "aria-invalid": "absent" },
	},
	{
		case: "an object's bare key outside every helper, which still compiles",
		path: "a.ts",
		content: `const classes = { flex: on, "p-4": wide, grid: dense };`,
		origins: { flex: "plain", grid: "plain", "p-4": "plain", on: "absent", dense: "absent" },
	},
	{
		case: "a ternary outside every helper, whose consequent is no key",
		path: "a.ts",
		content: "const a = on ? flex : grid;",
		origins: { flex: "absent", grid: "absent" },
	},
	{
		case: "a shorthand entry of a helper's object, which compiles and certifies nothing",
		path: "a.ts",
		content: "const a = cn({ hidden, flex: on }, sticky, fixed);",
		origins: { hidden: "plain", flex: "helper", sticky: "absent", fixed: "absent" },
	},
	{
		// `button` is a recipe, here or imported: its keys name its options, and only
		// its `class` is a class list. `quiet` names a variant: collected, and
		// marked, so a lint rule does not call it an unknown class.
		case: "a key in the options of a function that is no class helper",
		path: "a.tsx",
		content: `const a = <i className={button({ tone: "quiet", class: "p-2" })} />;`,
		origins: { tone: "plain", quiet: "expression", class: "plain", "p-2": "attribute" },
	},
	{
		case: "an option's value a ternary chooses, and a quoted class key's",
		path: "a.tsx",
		content: `const a = <i className={button({ size: big ? "lg" : "sm", "className": on ? "flex" : "grid" })} />;`,
		origins: { lg: "expression", sm: "expression", flex: "attribute", grid: "attribute" },
	},
	{
		case: "a key of a class helper inside a function's options",
		path: "a.tsx",
		content: `const a = <i className={button({ class: cn({ flex: on }) })} />;`,
		origins: { flex: "helper", class: "plain" },
	},
	{
		case: "a Markdown code span, which is a sentence's word",
		path: "notes.md",
		content: "Use `flex-col` for stacking.",
		origins: { "flex-col": "plain" },
	},
	{
		case: "a fenced block's code, which is code",
		path: "notes.md",
		content: "```js\nconst sticky = 'flex';\n```\n",
		origins: { sticky: "absent", flex: "plain" },
	},
	...[
		["a .mjs file", "a.mjs"],
		["a file with no path", undefined],
	].map(
		([name, path]): Row => ({
			case: `${name}, which has no dialect and is read whole`,
			path,
			content: "const resize = cn(flex, hidden);",
			origins: { resize: "plain", flex: "plain", hidden: "plain" },
		}),
	),

	// Every helper the scanner reads, by its name (scanner/helper-names.ts):
	// what holds for one holds for each, so the table asks all of them.
	...HELPERS.map(
		({ name, form, content, classes, code }): Row => ({
			case: `${form} in ${name}()`,
			path: "a.ts",
			content,
			origins: { ...Object.fromEntries(classes.map((value) => [value, "helper"])), ...code },
			helpers: Object.fromEntries(classes.map((value) => [value, name])),
		}),
	),

	// Helper calls in every dialect, which RI-1411 promises.
	...[
		["a .vue <script>", "a.vue", `<script setup>\nconst a = cn("p-2");\n</script>`],
		["a .svelte <script>", "a.svelte", `<script>\nconst a = cn("p-2");\n</script>`],
		["an .html <script>", "a.html", `<script>\nconst a = cn("p-2");\n</script>`],
		["an .astro frontmatter", "a.astro", `---\nconst a = cn("p-2");\n---\n`],
		["an .astro attribute", "a.astro", `<div class={cn("p-2")}></div>`],
		["a .svelte attribute", "a.svelte", `<div class={cn("p-2")}></div>`],
	].map(
		([name, path, content]): Row => ({
			case: `a helper call in ${name}`,
			path,
			content,
			origins: { "p-2": "helper", cn: "absent" },
			helpers: { "p-2": "cn" },
		}),
	),
	{
		case: "a variant config in a .svelte <script>, whose structure is no class",
		path: "a.svelte",
		content: `<script>\nconst v = cva("p-2", { variants: { size: { sm: "px-2" } } });\n</script>`,
		origins: {
			"p-2": "helper",
			"px-2": "helper",
			cva: "absent",
			variants: "absent",
			size: "absent",
			sm: "absent",
		},
	},
	{
		case: "an .astro class attribute's expression, whose code is no class",
		path: "a.astro",
		content: `<div class={on ? "flex" : "grid"}></div>`,
		origins: { flex: "attribute", grid: "attribute", on: "absent" },
	},

	// safelist(), and words outside every site.
	{
		case: "safelist()'s literals, and the helper's name",
		path: "a.ts",
		content: `const s = safelist("stroke-cap-round", "underline");`,
		origins: { "stroke-cap-round": "safelist", underline: "safelist" },
		helpers: { "stroke-cap-round": "safelist", underline: "safelist" },
	},
	{
		// A key is a key whatever comment stands between it and its `:`, as the
		// config reader has always read one (object-literal.ts), and a key of
		// safelist()'s argument names no class.
		case: "a quoted key with a comment before its colon, in safelist()",
		path: "a.ts",
		content: `const s = safelist({ "p-2" /* note */ : "underline" });`,
		origins: { "p-2": "plain", underline: "safelist" },
	},
	{
		// A line comment ends at a carriage return, as a literal does.
		case: "a call on the line after a comment that ends in a carriage return",
		path: "a.ts",
		content: `// a note\rconst a = cn("p-2");`,
		origins: { "p-2": "helper" },
	},
	{
		case: "a token outside every site",
		path: "notes.md",
		content: "Use flex-col for stacking.",
		origins: { "flex-col": "plain" },
	},
];

rows(
	ROWS.map((row) => [row.case, row] as const),
	(_case, { path, content, origins, helpers = {} }) => {
		const input = { path, content };
		// One kit reading, with its parity and span contract; the authored
		// candidates are the production reading the editor's checks take.
		expect(originsAt(input, Object.keys(origins))).toEqual(origins);
		const authored = authoredCandidates(input);
		const values = new Set(authored.map((candidate) => candidate.value));
		for (const [value, origin] of Object.entries(origins)) {
			expect(values.has(value), `${value} authored`).toBe(authoredOrigin(origin));
		}
		const named = Object.fromEntries(
			authored
				.filter((candidate) => candidate.helperName !== undefined)
				.map((candidate) => [candidate.value, candidate.helperName]),
		);
		expect(named).toMatchObject(helpers);
	},
);

test("asks every helper name the scanner reads", () => {
	const asked = new Set(ROWS.flatMap((row) => Object.values(row.helpers ?? {})));
	const names = [...CLASS_HELPER_NAMES, ...VARIANT_HELPER_NAMES, ...CLASS_MAP_HELPER_NAMES];
	expect(names.filter((name) => !asked.has(name))).toEqual([]);
});

/**
 * What an `@import` target is to Rainbow Index: the marker that says "compile
 * this file", the preset and the themes, which activate and are read, any other
 * file of the package, Tailwind's, or something else. Read off the target's
 * spelling alone. What a specifier is as a path — a URL, the project's own
 * file, a package's, an alias — is project/specifiers.ts'.
 */

/** The package itself, the activation import's canonical spelling: `@import "rainbowindex";`. */
export const RI_ACTIVATION_SPECIFIER = "rainbowindex";

/**
 * The activation imports that are *only* markers: they name the package to say
 * "compile this file" and carry no directives of their own. The import inliner
 * has nothing to read in them, so it leaves the entry's copy alone and drops a
 * nested one rather than resolving either.
 */
const RI_MARKER_TARGETS: ReadonlySet<string> = new Set([
	RI_ACTIVATION_SPECIFIER,
	"rainbowindex/index.css",
]);

/**
 * The preset, which activates too: a stylesheet whose only Rainbow Index
 * content is `@import "rainbowindex/tailwind.css"` is unmistakably asking to be
 * compiled. It is deliberately *not* a marker: it is a real stylesheet full of
 * directives, and the inliner has to resolve and read it like any other package
 * preset.
 */
export const RI_PRESET_IMPORT_SPECIFIER = "rainbowindex/tailwind.css";

/**
 * The semantic themes, which are a family rather than one file, so this is a
 * shape. The character class is deliberately narrow: it admits a file name and
 * nothing that could climb out of the directory.
 */
const RI_THEME_IMPORT_PATTERN = "rainbowindex/themes/[A-Za-z0-9_-]+\\.css";
const RI_THEME_IMPORT_RE = new RegExp(`^${RI_THEME_IMPORT_PATTERN}$`);

/**
 * What an `@import` target is to Rainbow Index:
 *
 * - `marker` — `rainbowindex`, `rainbowindex/index.css`: says "compile this
 *   file" and carries no directives ({@link RI_MARKER_TARGETS});
 * - `preset` — `rainbowindex/tailwind.css`, and `theme` —
 *   `rainbowindex/themes/<name>.css`: activate too, and are stylesheets of
 *   directives to be read;
 * - `package` — any other file of the package;
 * - `tailwind` — `tailwindcss` or one of its files, which `migrate` replaces;
 * - `other` — everything else.
 */
export type SpecifierKind = "marker" | "preset" | "theme" | "package" | "tailwind" | "other";

export function classifySpecifier(target: string): SpecifierKind {
	if (RI_MARKER_TARGETS.has(target)) return "marker";
	if (target === RI_PRESET_IMPORT_SPECIFIER) return "preset";
	if (RI_THEME_IMPORT_RE.test(target)) return "theme";
	if (target.startsWith("rainbowindex/")) return "package";
	if (target === "tailwindcss" || target.startsWith("tailwindcss/")) return "tailwind";
	return "other";
}

/**
 * Which of Tailwind's files a `tailwind` target names: `theme` for
 * `tailwindcss/theme.css`, `index` for the package itself. Null for a target
 * that is not Tailwind's.
 */
export function tailwindFileOf(target: string): string | null {
	if (classifySpecifier(target) !== "tailwind") return null;
	return target.slice("tailwindcss/".length).replace(/\.css$/, "") || "index";
}

/** The kinds an `@import` of this package or one of its files is. */
const PACKAGE_KINDS: ReadonlySet<SpecifierKind> = new Set(["marker", "preset", "theme", "package"]);

/**
 * Whether an `@import` names this package or one of its files — the marker,
 * the preset, a theme, or any other file it ships.
 */
export function isPackageSpecifier(target: string): boolean {
	return PACKAGE_KINDS.has(classifySpecifier(target));
}

/** Does this `@import` target activate the compiler? */
export function isRIImportSpecifier(target: string): boolean {
	const kind = classifySpecifier(target);
	return kind === "marker" || kind === "preset" || kind === "theme";
}

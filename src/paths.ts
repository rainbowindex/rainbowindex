/**
 * Paths as text: joined, normalised and split without a filesystem, for the
 * modules an editor host runs in a browser (`rainbowindex/editor` may reach no
 * `node:` import).
 *
 * Every path here is read the way TypeScript reads the paths in a config — `\`
 * as `/` — and written with `/`. A Node caller hands a result to `node:path` or
 * `node:fs`, both of which take `/` on every platform; a host comparing paths
 * against its own spelling (VS Code's `fsPath`) normalises the result first.
 */

/** `\` read as `/`, the way TypeScript reads every path it is given. */
export function slashes(path: string): string {
	return path.replaceAll("\\", "/");
}

/**
 * The part of a path no `..` can climb above: `/`, a drive (`C:/`), or a UNC
 * share (`//server/share/`). Empty for a relative path.
 */
function rootOf(path: string): string {
	const unc = /^\/\/[^/]+\/[^/]+(?:\/|$)/.exec(path);
	if (unc !== null) return unc[0].endsWith("/") ? unc[0] : `${unc[0]}/`;
	const drive = /^[A-Za-z]:(?:\/|$)/.exec(path);
	if (drive !== null) return `${drive[0].slice(0, 2)}/`;
	return path.startsWith("/") ? "/" : "";
}

/** Whether `path` names a place on its own, without a folder to start from. */
export function isAbsolutePath(path: string): boolean {
	return rootOf(slashes(path)) !== "";
}

/** `path` with `.` and `..` resolved and repeated separators collapsed. */
export function normalizePath(path: string): string {
	const text = slashes(path);
	const root = rootOf(text);
	const joined = normalizeSegments(text.slice(root.length).split("/"), root).join("/");
	return root === "" && joined === "" ? "." : root + joined;
}

/**
 * `segments` with `.`, empty ones and each `..` that climbs back over a name
 * resolved. A `..` with no name before it is dropped under a `root`, which no
 * `..` climbs above, and kept, leading, for a relative path — so a relative
 * path that climbs out of where it starts is the one whose result starts with
 * `..`. For a reader that splits a path its own way, where `\` is not a
 * separator.
 */
export function normalizeSegments(segments: Iterable<string>, root: string): string[] {
	const kept: string[] = [];
	for (const segment of segments) {
		if (segment === "" || segment === ".") continue;
		if (segment !== "..") kept.push(segment);
		else if (kept.length > 0 && kept[kept.length - 1] !== "..") kept.pop();
		else if (root === "") kept.push("..");
	}
	return kept;
}

/** `path` read from `base`: itself when it is absolute. */
export function joinPath(base: string, path: string): string {
	return isAbsolutePath(path) ? normalizePath(path) : normalizePath(`${base}/${path}`);
}

/** The folder holding `path`; a root is its own. */
export function parentPath(path: string): string {
	const text = normalizePath(path);
	const root = rootOf(text);
	const cut = text.lastIndexOf("/");
	return cut < root.length ? (root === "" ? "." : root) : text.slice(0, cut);
}

/**
 * `dir`, normalised, then each folder above it, nearest first, up to its root
 * ({@link parentPath}) — `.` for a relative one: where a lookup that climbs to
 * the nearest file of a name looks, in turn.
 */
export function* ancestors(dir: string): Generator<string, void, undefined> {
	let at = normalizePath(dir);
	while (true) {
		yield at;
		const parent = parentPath(at);
		if (parent === at) return;
		at = parent;
	}
}

/**
 * The `node_modules` folders a package is looked up in from `dir`, nearest
 * first, as Node's resolver lists them: one in `dir` and in each folder above
 * it ({@link ancestors}), but for a folder that is itself a `node_modules`.
 */
export function* nodeModulesFolders(dir: string): Generator<string, void, undefined> {
	for (const at of ancestors(dir)) {
		if (at.slice(at.lastIndexOf("/") + 1) !== "node_modules") yield joinPath(at, "node_modules");
	}
}

/**
 * A key with one `*` in it — a tsconfig `paths` key, a package `exports` key —
 * as the text before and after the star; null for a key with none, or with
 * more than one, which neither grammar reads as a pattern. How a specifier
 * matches one, and which of several wins, is each grammar's own: TypeScript's
 * star may match nothing, Node's may not, and they break a tie differently.
 */
export function starPattern(
	key: string,
): { readonly prefix: string; readonly suffix: string } | null {
	const star = key.indexOf("*");
	if (star === -1 || key.indexOf("*", star + 1) !== -1) return null;
	return { prefix: key.slice(0, star), suffix: key.slice(star + 1) };
}

/** Whether `path` has a `..` segment, read the way TypeScript reads a path: it may climb out of where it is read from. */
export function climbsOut(path: string): boolean {
	return slashes(path).split("/").includes("..");
}

/**
 * Whether `path` stays inside the folder it is read from: relative, and no `..`
 * in it climbs above where it starts — `src/../ui` stays, `..ui` is a name.
 */
export function staysInside(path: string): boolean {
	if (isAbsolutePath(path)) return false;
	const normal = normalizePath(path);
	return normal !== ".." && !normal.startsWith("../");
}

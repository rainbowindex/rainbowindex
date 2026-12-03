// ---------------------------------------------------------------------------
// Per-filetype extractors — the scanner's public entry points
// ---------------------------------------------------------------------------
// How a file of each type is read: the class-list sites its type writes, one
// table per type, read in one walk in source order, each by the collector that
// knows it, over the file's regions as its dialect reads them (regions.ts); and
// then what is left of its text, its code and tags blanked. The grammar, sinks
// and collectors live in sibling modules (token-grammar.ts, token-scan.ts,
// sites.ts, attribute-sites.ts, expression.ts, helper-collectors.ts, sinks.ts,
// regions.ts, svg-geometry.ts), the JavaScript walkers in js/, the
// variant-group expander in vocabulary/.

import { CSS_NAME_CHARS } from "../css/names.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import { blank } from "../text.js";
import { MARKUP_ATTRIBUTES, OBJECT_KEY, SCRIPT_ATTRIBUTES } from "./attribute-sites.js";
import { HELPER_SITES, insideSpans, SAFELIST_SITE } from "./helper-collectors.js";
import { isObjectKeyAt, prevCodeIndex } from "../js/scan.js";
import { forEachMatchInOrder } from "./regex-drive.js";
import type { RegionKind } from "./region-reader.js";
import { type Dialect, Regions } from "./regions.js";
import type { CallSpan, SiteKind, SiteReading } from "./sites.js";
import {
	CandidateCollector,
	type CandidateSink,
	type ClassCandidate,
	FileReport,
	SetSink,
} from "./sinks.js";
import { type SourceFileExtension, sourceFileExtension } from "./source-files.js";
import { blankSvgGeometry } from "./svg-geometry.js";
import { dropLongLines } from "./long-lines.js";
import { MAX_LINE_LENGTH, TOKEN_WORD_RE } from "./token-grammar.js";
import { scanText } from "./token-scan.js";

export interface SourceExtractionInput {
	path?: string;
	content: string;
}

/** How a file of one type is read. */
interface FileType {
	/** What its regions are written in: null for a file with no type, one code region. */
	readonly dialect: Dialect | null;
	/** What its SVG geometry is told apart in, when not its own regions: a file with no type has to be read as markup for it. */
	readonly geometry?: Dialect;
	/** Its class-list sites, in the order a tie between two at one place goes. */
	readonly sites: readonly SiteKind[];
	/** The sites' patterns, in the same order. */
	readonly patterns: readonly RegExp[];
	/** Whether the whole-file scan reads its text with the words of its code and tags blanked ({@link readableText}). */
	readonly blankCode: boolean;
}

function fileType(
	dialect: Dialect | null,
	sites: readonly SiteKind[],
	rest: Pick<FileType, "geometry" | "blankCode">,
): FileType {
	return { dialect, sites, patterns: sites.map((site) => site.re), ...rest };
}

/** Script: its attributes, its helper calls, its `className:` keys, and `safelist()`. */
const script = (dialect: Dialect): FileType =>
	fileType(dialect, [...SCRIPT_ATTRIBUTES, ...HELPER_SITES, OBJECT_KEY, SAFELIST_SITE], {
		blankCode: true,
	});
/** Markup: its attributes, its helper calls and `safelist()`. Its `class:` is no object key. */
const markup = (dialect: keyof typeof MARKUP_ATTRIBUTES): FileType =>
	fileType(dialect, [...MARKUP_ATTRIBUTES[dialect], ...HELPER_SITES, SAFELIST_SITE], {
		blankCode: true,
	});

/**
 * Each file type the scanner reads, one row per extension (source-files.ts), so
 * an extension added there is a type error here until it has its row. `.ts` is
 * script without JSX, because its `<T>x` is a type assertion; `.js` reads JSX,
 * which a React app writes there too.
 */
const FILE_TYPES: Readonly<Record<SourceFileExtension, FileType>> = {
	ts: script("script"),
	js: script("jsx"),
	jsx: script("jsx"),
	tsx: script("jsx"),
	md: script("markdown"),
	mdx: script("mdx"),
	html: markup("html"),
	vue: markup("vue"),
	svelte: markup("svelte"),
	astro: markup("astro"),
};

/**
 * A file with no type, or no path: one code region, read whole by the
 * whole-file scan, and only for its `safelist()` calls besides — the most
 * permissive reading, since nothing says what its text is.
 */
const UNTYPED: FileType = fileType(null, [SAFELIST_SITE], { geometry: "html", blankCode: false });

/** The type of the file at `path`: its row, or {@link UNTYPED} when the scanner has no reading of such a file, or there is no path. */
function fileTypeOf(path: string | undefined): FileType {
	const extension = path === undefined ? null : sourceFileExtension(path);
	return extension === null ? UNTYPED : FILE_TYPES[extension];
}

/** A word that can name an object key. A number, or a dotted or starred word, is none. */
const BARE_KEY_NAME_RE = new RegExp(String.raw`^[\p{L}${CSS_NAME_CHARS}_@][^.*]*$`, "u");

/**
 * Whether the code word at `at`, in a code region from `from`, is an object
 * key: `{ flex: on }` ({@link isObjectKeyAt}). The region bounds the look back:
 * a comment or a literal before the word is a region of its own.
 */
function isBareKey(content: string, at: number, word: string, from: number): boolean {
	return (
		BARE_KEY_NAME_RE.test(word) &&
		isObjectKeyAt(content, prevCodeIndex(content, at, from), at + word.length, from, content.length)
	);
}

/**
 * `content` as the whole-file scan reads it: its literals, comments and text,
 * with the words of its code and tags blanked, and of `configs`, the variant
 * configs their reader alone reads. Lengths, line breaks and punctuation stay, so
 * a word beside a blanked region reads as it did: nothing starts a token after the
 * `>` of `<p>flex</p>` or the `}` of `${a}flex`, and RI-1411 counts the source's
 * lines.
 *
 * A code word stays where it is more than code:
 *
 * - An object key, since `{ flex: on }` handed to a helper elsewhere still compiles.
 * - A word touching a `[`, whose token the grammar's filters know whole. Blanked,
 *   the `aria-invalid` of `rest["aria-invalid"]` would read as a class.
 * - The start of a Markdown code span, which is a sentence's word: `` `flex-col` ``.
 */
function readableText(
	content: string,
	regions: Regions,
	configs: readonly CallSpan[],
	dialect: Dialect | null,
): string {
	const inConfig = insideSpans(configs);
	const prose = dialect === "markdown" || dialect === "mdx";
	return content.replace(TOKEN_WORD_RE, (word: string, at: number) => {
		if (!inConfig(at)) {
			const region = regions.regionAt(at);
			const kind = regions.kindOf(region);
			if (kind !== "code" && kind !== "tag") return word;
			if (kind === "code") {
				if (content[at + word.length] === "[") return word;
				const from = regions.startOf(region);
				if (isBareKey(content, at, word, from)) return word;
				if (prose && content[from - 1] === "`") return word;
			}
		}
		return blank(word);
	});
}

/**
 * Read `input` into `sink`, and answer how many over-long lines the whole-file
 * scan dropped: its class-list sites first, in one walk in source order, then
 * what is left of its text.
 */
function extractInto(sink: CandidateSink, input: SourceExtractionInput): number {
	const file = fileTypeOf(input.path);
	const regions = new Regions(input.content, file.dialect);
	const content = blankSvgGeometry(
		input.content,
		file.geometry === undefined ? regions : new Regions(input.content, file.geometry),
	);
	const reading: SiteReading = {
		sink,
		source: content,
		// Asked only of a site, by when the regions are read.
		get jsx() {
			return regions.jsx;
		},
		regions,
		configs: [],
		callReach: -1,
	};
	forEachMatchInOrder(file.patterns, content, (which, match) =>
		file.sites[which].read(reading, match),
	);
	const text = file.blankCode
		? readableText(content, regions, reading.configs, file.dialect)
		: content;
	const lines = dropLongLines(text);
	scanText(sink, lines);
	return lines.dropped;
}

/**
 * RI-1411: the whole-file scan dropped `count` over-long lines of the file at
 * `path`. A class list on a dropped line simply never generating is the
 * scanner's worst failure mode to debug, so it is said rather than lost —
 * where the caller judges it worth saying: a dependency's dist is minified by
 * design (scanner/sources.ts).
 */
function longLinesDropped(path: string | undefined, count: number): Diagnostic {
	return diagnostic(
		"RI-1411",
		`${count} line(s) longer than ${MAX_LINE_LENGTH} characters were skipped by the class scanner (minified-input guard). Class attributes and helper calls on those lines are still read, and other class references there aren't. Split the long lines.`,
		{ file: path },
	);
}

/** One file's scan, as the build keeps it: its classes, what reading it raised, and its RI-1411 count. */
export interface FileScan {
	readonly classes: Set<string>;
	/** The file's diagnostics, each once, RI-1411 aside. */
	readonly diagnostics: readonly Diagnostic[];
	/** Lines the whole-file scan dropped for length — RI-1411's count. */
	readonly longLinesDropped: number;
}

/** The build's scan of one file. Reports nothing: the caller replays the scan's diagnostics where it decides. */
export function scanFile(input: SourceExtractionInput): FileScan {
	const classes = new Set<string>();
	const report = new FileReport();
	const dropped = extractInto(new SetSink(classes, report, input.path), input);
	return { classes, diagnostics: report.diagnostics, longLinesDropped: dropped };
}

/**
 * Report what a file's reading raised: RI-1411 first, as the file is read, unless
 * `longLines` is false, then the rest in order.
 */
export function replay(
	report: Report,
	path: string | undefined,
	scan: Omit<FileScan, "classes">,
	longLines = true,
): void {
	if (longLines && scan.longLinesDropped > 0) {
		report.report(longLinesDropped(path, scan.longLinesDropped));
	}
	for (const found of scan.diagnostics) report.report(found);
}

/**
 * Every class `input` holds, what reading it raises reported to `report`. The
 * editor entry's form, which a host calls with no Report: an absent one is
 * {@link DISCARD}.
 */
export function extractClassesFromSource(
	input: SourceExtractionInput,
	report: Report = DISCARD,
): Set<string> {
	const scan = scanFile(input);
	replay(report, input.path, scan);
	return scan.classes;
}

/**
 * Position-aware variant of `extractClassesFromSource` for editor tooling: one
 * reading, so the value set of the result equals `extractClassesFromSource(input)`.
 * Each candidate additionally carries its source span and its collection origin.
 * Candidates are sorted by position and deduped by span + value; a span found by
 * both the whole-file scan and a context-aware collector reports the collector's
 * origin.
 */
export function extractClassCandidates(
	input: SourceExtractionInput,
	report: Report = DISCARD,
): ClassCandidate[] {
	const found = new FileReport();
	const collector = new CandidateCollector(found, input.path);
	const longLinesDropped = extractInto(collector, input);
	replay(report, input.path, { diagnostics: found.diagnostics, longLinesDropped });
	return collector.finish();
}

/** One region of a source file as the scanner reads the file: what it is, and where it stands. */
export interface SourceRegion {
	/** Code, a tag, a literal's text, a comment or text (scanner/region-reader.ts' `RegionKind`). */
	readonly kind: RegionKind;
	/** [start, end) of the region in the file. */
	readonly span: readonly [start: number, end: number];
}

/**
 * The region the character at `offset` of `input` stands in, as the scanner
 * reads the file in the dialect its path names (regions.ts): a string's or a
 * template's text, an attribute value, a comment, JSX or markup text, a tag, or
 * code. `null` for an offset outside the file. For an editor that asks whether
 * the cursor is in a string, a comment or JSX text, answered by the reading the
 * class scan itself takes, rather than by a lexer of its own. A file whose path
 * names no dialect the scanner reads is one code region.
 */
export function sourceRegionAt(input: SourceExtractionInput, offset: number): SourceRegion | null {
	if (!Number.isInteger(offset) || offset < 0 || offset >= input.content.length) return null;
	const regions = new Regions(input.content, fileTypeOf(input.path).dialect);
	const region = regions.regionAt(offset);
	return { kind: regions.kindOf(region), span: [regions.startOf(region), regions.endOf(region)] };
}

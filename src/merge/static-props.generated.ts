/**
 * `ri()` conflict claims for static utilities — the full-class-name table.
 *
 * GENERATED FILE — `pnpm gen claims` writes it, and
 * `__tests__/core/generated.test.ts` fails when it is not what the script
 * produces. Do not edit: every claim below is the set of properties the utility
 * families emit for that class, so the engine and its claim cannot drift apart.
 * The deliberate exceptions, and the reason each one exists, live in
 * `scripts/claims/ledgers.mjs`.
 *
 * Kept apart from prefix-props.generated.ts because the two answer different questions:
 * this one is keyed by a whole class name (`flex`, `sr-only`), that one by a
 * prefix a value follows (`p-`, `text-`). Data only: merge/claim-tables.ts
 * decodes both.
 */

/**
 * One entry per distinct claim, in the encoding `encodeClaimGroup`
 * (merge/claim-codec.ts) writes and merge/claim-tables.ts decodes: the
 * properties, `|`, then every static utility, space-separated that claims
 * exactly those, so each name is still a literal string in this file, which is
 * what a grep for a class has to find. A `~family:` prefix on a property scopes
 * the claim to that family's merge key, partitioning the property instead of
 * renaming it: two families that write one property on different elements must
 * not annihilate each other.
 */
export const STATIC_CLAIM_GROUPS: readonly string[] = [
	"container-type|@container @container-normal",
	"position|absolute fixed relative static sticky",
	"accent-color|accent-auto",
	"vertical-align|align-baseline align-bottom align-middle align-sub align-super align-text-bottom align-text-top align-top",
	"anchor-scope|anchor-scope-all anchor-scope-none",
	"animation-direction|animate-alternate animate-alternate-reverse animate-normal animate-reverse",
	"animation-fill-mode|animate-fill-backwards animate-fill-both animate-fill-forwards animate-fill-none",
	"animation|animate-in animate-none animate-out",
	"animation-iteration-count|animate-infinite animate-once animate-twice",
	"animation-play-state|animate-paused animate-running",
	"-webkit-font-smoothing -moz-osx-font-smoothing|antialiased subpixel-antialiased",
	"appearance|appearance-auto appearance-none",
	"aspect-ratio|aspect-auto aspect-square aspect-video",
	// backdrop-blur-none: it clears the blur slot and nothing else, so it claims what every other
	// backdrop-blur spelling claims — which is what lets it dedupe against `backdrop-blur-lg` while
	// leaving a `backdrop-invert` beside it alone
	"--ri-backdrop-blur backdrop-filter|backdrop-blur-none",
	// backdrop-filter: see `filter` — the bare backdrop form enables without resetting
	"backdrop-filter|backdrop-filter",
	// backdrop-filter-none: see filter-none — the backdrop chain resets the same way
	"backdrop-filter --ri-backdrop-blur --ri-backdrop-brightness --ri-backdrop-contrast --ri-backdrop-grayscale --ri-backdrop-hue-rotate --ri-backdrop-invert --ri-backdrop-saturate --ri-backdrop-sepia --ri-backdrop-opacity|backdrop-filter-none",
	"--ri-backdrop-grayscale backdrop-filter|backdrop-grayscale",
	"--ri-backdrop-invert backdrop-filter|backdrop-invert",
	"--ri-backdrop-sepia backdrop-filter|backdrop-sepia",
	"backface-visibility|backface-hidden backface-visible",
	"flex-basis|basis-auto basis-full",
	"background-size|bg-auto bg-contain bg-cover",
	"background-blend-mode|bg-blend-color bg-blend-color-burn bg-blend-color-dodge bg-blend-darken bg-blend-difference bg-blend-exclusion bg-blend-hard-light bg-blend-hue bg-blend-lighten bg-blend-luminosity bg-blend-multiply bg-blend-normal bg-blend-overlay bg-blend-saturation bg-blend-screen bg-blend-soft-light",
	"background-position|bg-bottom bg-bottom-left bg-bottom-right bg-center bg-left bg-right bg-top bg-top-left bg-top-right",
	"background-clip|bg-clip-border bg-clip-content bg-clip-padding bg-clip-text",
	"background-attachment|bg-fixed bg-local bg-scroll",
	"--ri-gradient-position background-image|bg-linear-to-b bg-linear-to-bl bg-linear-to-br bg-linear-to-l bg-linear-to-r bg-linear-to-t bg-linear-to-tl bg-linear-to-tr",
	"background-repeat|bg-no-repeat bg-repeat bg-repeat-round bg-repeat-space bg-repeat-x bg-repeat-y",
	"background-image|bg-none",
	"background-origin|bg-origin-border bg-origin-content bg-origin-padding",
	"display|block contents flex flow-root grid hidden inline inline-block inline-flex inline-grid inline-table list-item table table-caption table-cell table-column table-column-group table-footer-group table-header-group table-row table-row-group",
	"--ri-enter-blur|blur-in",
	"--ri-blur filter|blur-none",
	"--ri-exit-blur|blur-out",
	"border-collapse|border-collapse border-separate",
	"border-style|border-dashed border-dotted border-double border-hidden border-none border-solid",
	"box-sizing|box-border box-content",
	"-webkit-box-decoration-break box-decoration-break|box-decoration-clone box-decoration-slice",
	"break-after|break-after-all break-after-auto break-after-avoid break-after-avoid-page break-after-column break-after-left break-after-page break-after-right",
	"word-break|break-all break-keep",
	"break-before|break-before-all break-before-auto break-before-avoid break-before-avoid-page break-before-column break-before-left break-before-page break-before-right",
	"break-inside|break-inside-auto break-inside-avoid break-inside-avoid-column break-inside-avoid-page",
	"overflow-wrap word-break|break-normal",
	"overflow-wrap|break-words wrap-anywhere wrap-break-word wrap-normal",
	"text-transform|capitalize lowercase normal-case uppercase",
	"caption-side|caption-bottom caption-top",
	"clear|clear clear-both clear-end clear-left clear-none clear-right clear-start",
	"visibility|collapse invisible visible",
	"contain|contain-content contain-inline-size contain-layout contain-none contain-paint contain-size contain-strict contain-style",
	"align-content|content-around content-baseline content-between content-center content-center-safe content-end content-end-safe content-evenly content-normal content-start content-stretch",
	"content|content-none",
	"corner-shape --ri-rounded-scale|corner-bevel corner-notch corner-round corner-scoop corner-square corner-squircle",
	"cursor|cursor-alias cursor-all-scroll cursor-auto cursor-cell cursor-col-resize cursor-context-menu cursor-copy cursor-crosshair cursor-default cursor-e-resize cursor-ew-resize cursor-grab cursor-grabbing cursor-help cursor-move cursor-n-resize cursor-ne-resize cursor-nesw-resize cursor-no-drop cursor-none cursor-not-allowed cursor-ns-resize cursor-nw-resize cursor-nwse-resize cursor-pointer cursor-progress cursor-row-resize cursor-s-resize cursor-se-resize cursor-sw-resize cursor-text cursor-vertical-text cursor-w-resize cursor-wait cursor-zoom-in cursor-zoom-out",
	"text-decoration-thickness|decoration-auto decoration-from-font",
	"text-decoration-style|decoration-dashed decoration-dotted decoration-double decoration-solid decoration-wavy",
	"--ri-numeric-fraction font-variant-numeric|diagonal-fractions stacked-fractions",
	// divide-dashed: a divide style is drawn between children, so it must not conflict with the
	// element's own border-style
	"~divide:border-style|divide-dashed divide-dotted divide-double divide-hidden divide-none divide-solid",
	// divide-x: a divider is drawn between the children, not on the element, and its reverse:0 is a
	// defensive reset — see space-x
	"~divide:border-inline-start-width ~divide:border-inline-end-width|divide-x",
	// divide-x-reverse: the flag composes with the family's own values instead of conflicting with
	// them, so `divide-x-reverse divide-x-4` keeps both classes
	"~divide:--ri-divide-x-reverse|divide-x-reverse",
	"~divide:border-block-start-width ~divide:border-block-end-width|divide-y",
	"~divide:--ri-divide-y-reverse|divide-y-reverse",
	"--ri-drop-shadow filter|drop-shadow-none",
	"--ri-enter-opacity|fade-in",
	"--ri-exit-opacity|fade-out",
	"field-sizing|field-sizing-content field-sizing-fixed",
	"fill|fill-none",
	// filter: the bare form enables the chain without contributing to it, so it claims the shorthand
	// alone and composes with every function to its left — `filter-none` below is the spelling that
	// resets them
	"filter|filter",
	// filter-none: the reset clears the whole chain, so it must dominate every individual filter
	// function to its left — each of those claims one slot
	"filter --ri-blur --ri-brightness --ri-contrast --ri-grayscale --ri-hue-rotate --ri-invert --ri-saturate --ri-sepia --ri-drop-shadow|filter-none",
	"flex|flex-auto flex-initial flex-none",
	"flex-direction|flex-col flex-col-reverse flex-row flex-row-reverse",
	"flex-wrap|flex-nowrap flex-wrap flex-wrap-reverse",
	"float|float-end float-left float-none float-right float-start",
	"font-stretch|font-stretch-condensed font-stretch-expanded font-stretch-extra-condensed font-stretch-extra-expanded font-stretch-normal font-stretch-semi-condensed font-stretch-semi-expanded font-stretch-ultra-condensed font-stretch-ultra-expanded",
	"forced-color-adjust|forced-color-adjust-auto forced-color-adjust-none",
	"--ri-grayscale filter|grayscale",
	"grid-auto-flow|grid-flow-col grid-flow-col-dense grid-flow-dense grid-flow-row grid-flow-row-dense",
	"hyphens|hyphens-auto hyphens-manual hyphens-none",
	"--ri-inset-ring-shadow box-shadow|inset-ring",
	"--ri-inset-shadow-color|inset-shadow-initial",
	"--ri-inset-shadow box-shadow|inset-shadow-none",
	"--ri-invert filter|invert",
	"isolation|isolate isolation-auto",
	"font-style|italic not-italic",
	"align-items|items-baseline items-baseline-last items-center items-center-safe items-end items-end-safe items-start items-stretch",
	"justify-content|justify-around justify-baseline justify-between justify-center justify-center-safe justify-end justify-end-safe justify-evenly justify-normal justify-start justify-stretch",
	"justify-items|justify-items-center justify-items-center-safe justify-items-end justify-items-end-safe justify-items-normal justify-items-start justify-items-stretch",
	"justify-self|justify-self-auto justify-self-center justify-self-center-safe justify-self-end justify-self-end-safe justify-self-start justify-self-stretch",
	"overflow display -webkit-box-orient -webkit-line-clamp|line-clamp-none",
	"text-decoration-line|line-through no-underline overline underline",
	"--ri-numeric-figure font-variant-numeric|lining-nums oldstyle-nums",
	"list-style-type|list-decimal list-disc list-none",
	"list-style-image|list-image-none",
	"list-style-position|list-inside list-outside",
	"mask-composite|mask-add mask-exclude mask-intersect mask-subtract",
	"mask-mode|mask-alpha mask-luminance mask-match",
	"mask-size|mask-auto mask-contain mask-cover",
	"mask-position|mask-bottom mask-bottom-left mask-bottom-right mask-center mask-left mask-right mask-top mask-top-left mask-top-right",
	"--ri-mask-radial-shape|mask-circle mask-ellipse",
	"mask-clip|mask-clip-border mask-clip-content mask-clip-fill mask-clip-padding mask-clip-stroke mask-clip-view mask-no-clip",
	"mask-repeat|mask-no-repeat mask-repeat mask-repeat-round mask-repeat-space mask-repeat-x mask-repeat-y",
	"mask-image|mask-none",
	"mask-origin|mask-origin-border mask-origin-content mask-origin-fill mask-origin-padding mask-origin-stroke mask-origin-view",
	"--ri-mask-radial-position|mask-radial-at-bottom mask-radial-at-bottom-left mask-radial-at-bottom-right mask-radial-at-center mask-radial-at-left mask-radial-at-right mask-radial-at-top mask-radial-at-top-left mask-radial-at-top-right",
	"--ri-mask-radial-size|mask-radial-closest-corner mask-radial-closest-side mask-radial-farthest-corner mask-radial-farthest-side",
	"mask-type|mask-type-alpha mask-type-luminance",
	"mix-blend-mode|mix-blend-color mix-blend-color-burn mix-blend-color-dodge mix-blend-darken mix-blend-difference mix-blend-exclusion mix-blend-hard-light mix-blend-hue mix-blend-lighten mix-blend-luminosity mix-blend-multiply mix-blend-normal mix-blend-overlay mix-blend-plus-darker mix-blend-plus-lighter mix-blend-saturation mix-blend-screen mix-blend-soft-light",
	"font-variant-numeric|normal-nums",
	"position width height padding margin overflow clip-path white-space border-width|not-sr-only sr-only",
	"object-position|object-bottom object-bottom-left object-bottom-right object-center object-left object-right object-top object-top-left object-top-right",
	"object-fit|object-contain object-cover object-fill object-none object-scale-down",
	"--ri-ordinal font-variant-numeric|ordinal",
	"transform-origin|origin-bottom origin-bottom-left origin-bottom-right origin-center origin-left origin-right origin-top origin-top-left origin-top-right",
	// outline-dashed: it fills the style slot with the value it gives `outline-style`, which it claims
	// — the slot has no other writer to conflict with
	"outline-style|outline-dashed outline-dotted outline-double outline-none outline-solid",
	// outline-hidden: it emits the `outline` shorthand, but claiming every sub-property is strictly
	// more precise: an `outline-offset-2` to its right survives and an `outline-dashed` to its left
	// does not
	"outline-style outline-width outline-color outline-offset|outline-hidden",
	"overflow|overflow-auto overflow-clip overflow-hidden overflow-scroll overflow-visible",
	"overflow-x|overflow-x-auto overflow-x-clip overflow-x-hidden overflow-x-scroll overflow-x-visible",
	"overflow-y|overflow-y-auto overflow-y-clip overflow-y-hidden overflow-y-scroll overflow-y-visible",
	"overscroll-behavior|overscroll-auto overscroll-contain overscroll-none",
	"overscroll-behavior-x|overscroll-x-auto overscroll-x-contain overscroll-x-none",
	"overscroll-behavior-y|overscroll-y-auto overscroll-y-contain overscroll-y-none",
	"paint-order|paint-fill paint-fill-markers paint-fill-markers-stroke paint-fill-stroke paint-fill-stroke-markers paint-markers paint-markers-fill paint-markers-fill-stroke paint-markers-stroke paint-markers-stroke-fill paint-normal paint-stroke paint-stroke-fill paint-stroke-fill-markers paint-stroke-markers paint-stroke-markers-fill",
	"perspective|perspective-none",
	"place-content|place-content-around place-content-baseline place-content-between place-content-center place-content-center-safe place-content-end place-content-end-safe place-content-evenly place-content-normal place-content-start place-content-stretch",
	"place-items|place-items-baseline place-items-center place-items-center-safe place-items-end place-items-end-safe place-items-start place-items-stretch",
	"place-self|place-self-auto place-self-center place-self-center-safe place-self-end place-self-end-safe place-self-start place-self-stretch",
	"pointer-events|pointer-events-auto pointer-events-none",
	"position-area|position-area-bottom position-area-bottom-center position-area-bottom-left position-area-bottom-right position-area-bottom-span-all position-area-center position-area-center-left position-area-center-right position-area-end position-area-left position-area-left-span-all position-area-right position-area-right-span-all position-area-self-end position-area-self-start position-area-span-all position-area-start position-area-top position-area-top-center position-area-top-left position-area-top-right position-area-top-span-all",
	"--ri-numeric-spacing font-variant-numeric|proportional-nums tabular-nums",
	"resize|resize resize-none resize-x resize-y",
	// ring: a bare ring is a 1px width; each composable family claims the shared `box-shadow` plus its
	// own slot var, so shadow/inset-shadow/ring/inset-ring coexist while same-family repeats dedupe
	"--ri-ring-shadow box-shadow|ring",
	"rotate|rotate-none",
	"scale|scale-3d scale-none",
	"color-scheme|scheme-dark scheme-light scheme-light-dark scheme-normal scheme-only-dark scheme-only-light",
	"scroll-behavior|scroll-auto scroll-smooth",
	"scrollbar-width|scrollbar-auto scrollbar-none scrollbar-thin",
	"scrollbar-gutter|scrollbar-gutter-auto scrollbar-gutter-both scrollbar-gutter-stable",
	"user-select|select-all select-auto select-none select-text",
	"align-self|self-auto self-baseline self-baseline-last self-center self-center-safe self-end self-end-safe self-start self-stretch",
	"--ri-sepia filter|sepia",
	"--ri-shadow-color|shadow-initial",
	"--ri-shadow box-shadow|shadow-none",
	"--ri-slashed-zero font-variant-numeric|slashed-zero",
	"--ri-enter-translate-y|slide-in-from-bottom slide-in-from-top",
	"--ri-enter-translate-x|slide-in-from-left slide-in-from-right",
	"--ri-exit-translate-y|slide-out-to-bottom slide-out-to-top",
	"--ri-exit-translate-x|slide-out-to-left slide-out-to-right",
	"scroll-snap-align|snap-align-none snap-center snap-end snap-start",
	"scroll-snap-stop|snap-always snap-normal",
	"scroll-snap-type|snap-both snap-none snap-x snap-y",
	"--ri-snap-strictness|snap-mandatory snap-proximity",
	// space-x-reverse: the flag composes with the family's own values instead of conflicting with
	// them, so `space-x-reverse space-x-4` keeps both classes
	"~space:--ri-space-x-reverse|space-x-reverse",
	"~space:--ri-space-y-reverse|space-y-reverse",
	"stroke-linecap|stroke-cap-butt stroke-cap-round stroke-cap-square",
	"stroke-dasharray|stroke-dash-dashed stroke-dash-dense stroke-dash-dot-dash stroke-dash-dotted stroke-dash-long stroke-dash-loose stroke-dash-none",
	"stroke-linejoin|stroke-join-arcs stroke-join-bevel stroke-join-miter stroke-join-miter-clip stroke-join-round",
	"stroke|stroke-none",
	"table-layout|table-auto table-fixed",
	"text-wrap|text-balance text-nowrap text-pretty text-wrap",
	"text-align|text-center text-end text-justify text-left text-right text-start",
	"text-overflow|text-clip text-ellipsis",
	"--ri-text-shadow-color|text-shadow-initial",
	"text-shadow|text-shadow-none",
	"touch-action|touch-auto touch-manipulation touch-none touch-pan-down touch-pan-left touch-pan-right touch-pan-up touch-pan-x touch-pan-y touch-pinch-zoom",
	"transform|transform transform-cpu transform-gpu transform-none",
	"transform-style|transform-3d transform-flat",
	"transform-box|transform-border transform-content transform-fill transform-stroke transform-view",
	"transition-property transition-timing-function transition-duration|transition transition-all transition-colors transition-opacity transition-shadow transition-transform",
	"transition-behavior|transition-discrete transition-normal",
	"transition-property|transition-none",
	// translate-3d: it only opts into the Z axis and claims the same property as `translate-none`, so
	// a later reset still wins and two of them dedupe
	"translate|translate-3d translate-none",
	"overflow text-overflow white-space|truncate",
	"vector-effect|vector-fixed-position vector-non-rotation vector-non-scaling-size vector-non-scaling-stroke vector-none",
	"--ri-gradient-via --ri-gradient-stops|via-none",
	"white-space|whitespace-break-spaces whitespace-normal whitespace-nowrap whitespace-pre whitespace-pre-line whitespace-pre-wrap",
	"will-change|will-change-auto will-change-contents will-change-scroll will-change-transform",
	"--ri-enter-scale|zoom-in",
	"--ri-exit-scale|zoom-out",
];

/**
 * Class names whose `-` spelling compiles to nothing although their root
 * negates, which only a resolver can tell (merge/claim-tables.ts,
 * `NAMES_WITH_NO_NEGATIVE`).
 */
export const NO_NEGATIVE_NAMES: readonly string[] = [
	"bg-conic bottom-auto col-auto col-end-auto col-start-auto end-auto inset-auto inset-be-auto",
	"inset-bs-auto inset-e-auto inset-s-auto inset-x-auto inset-y-auto left-auto m-auto mb-auto",
	"mbe-auto mbs-auto me-auto ml-auto mr-auto ms-auto mt-auto mx-auto my-auto order-first order-last",
	"order-none right-auto rotate-none row-auto row-end-auto row-start-auto scale-3d scale-none",
	"space-x-reverse space-y-reverse start-auto top-auto translate-3d translate-none",
	"underline-offset-auto z-auto zoom-in zoom-out",
];

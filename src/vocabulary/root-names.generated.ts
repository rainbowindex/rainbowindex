/**
 * What the registration rows (utilities/roots/) say of each root, as
 * vocabulary/roots.ts reads it: every root, and the roots each fact holds for.
 *
 * GENERATED FILE — `pnpm gen roots` writes it, and
 * `__tests__/core/generated.test.ts` fails when it is not what the script
 * produces. Do not edit: a root and what it takes are stated on its
 * registration row, and this follows.
 */

/** Every root a functional class can be built on, in row order. */
export const ROOT_NAMES: readonly string[] = [
	"p px py pt pb pl pr ps pe pbs pbe m mx my mt mb ml mr ms me mbs mbe gap gap-x gap-y inset",
	"inset-x inset-y top bottom left right start end inset-s inset-e inset-bs inset-be scroll-m",
	"scroll-mx scroll-my scroll-mt scroll-mb scroll-ml scroll-mr scroll-ms scroll-me scroll-mbs",
	"scroll-mbe scroll-p scroll-px scroll-py scroll-pt scroll-pb scroll-pl scroll-pr scroll-ps",
	"scroll-pe scroll-pbs scroll-pbe space-x space-y fluid p-fluid px-fluid py-fluid pt-fluid",
	"pb-fluid pl-fluid pr-fluid ps-fluid pe-fluid pbs-fluid pbe-fluid m-fluid mx-fluid my-fluid",
	"mt-fluid mb-fluid ml-fluid mr-fluid ms-fluid me-fluid mbs-fluid mbe-fluid gap-fluid gap-x-fluid",
	"gap-y-fluid inset-fluid inset-x-fluid inset-y-fluid top-fluid bottom-fluid left-fluid",
	"right-fluid start-fluid end-fluid size w h inline block min-w max-w min-h max-h min-inline",
	"max-inline min-block max-block text-fluid font font-stretch line-clamp leading tracking indent",
	"tab align content list list-image font-features underline-offset text decoration bg border",
	"border-x border-y border-t border-b border-l border-r border-s border-e border-bs border-be",
	"outline stroke fill accent caret divide bg-position bg-size bg-linear-to bg-linear bg-conic",
	"bg-radial from via to rounded rounded-t rounded-b rounded-l rounded-r rounded-s rounded-e",
	"rounded-bs rounded-be rounded-tl rounded-tr rounded-bl rounded-br rounded-ss rounded-se",
	"rounded-es rounded-ee rounded-scale corner divide-x divide-y outline-offset z order grid-cols",
	"grid-rows col col-start col-end col-span row row-start row-end row-span auto-cols auto-rows",
	"columns object basis flex grow shrink border-spacing border-spacing-x border-spacing-y aspect",
	"anchor-scope @container @anchor @anchor-to position-area cursor will-change scrollbar-thumb",
	"scrollbar-track placeholder shadow inset-shadow text-shadow ring ring-offset inset-ring opacity",
	"duration delay ease transition perspective perspective-origin transform origin zoom translate",
	"translate-x translate-y translate-z rotate rotate-x rotate-y rotate-z skew skew-x skew-y scale-x",
	"scale-y scale-z scale drop-shadow filter backdrop-filter brightness contrast saturate grayscale",
	"invert sepia hue-rotate backdrop-brightness backdrop-contrast backdrop-saturate",
	"backdrop-grayscale backdrop-invert backdrop-sepia backdrop-hue-rotate backdrop-opacity blur",
	"backdrop-blur mask mask-position mask-size mask-linear mask-conic mask-radial mask-linear-from",
	"mask-linear-to mask-radial-from mask-radial-to mask-conic-from mask-conic-to mask-t-from",
	"mask-t-to mask-r-from mask-r-to mask-b-from mask-b-to mask-l-from mask-l-to mask-x-from",
	"mask-x-to mask-y-from mask-y-to animate fade-in fade-out zoom-in zoom-out spin-in spin-out",
	"blur-in blur-out animate-duration animate-delay animate-ease slide-in-from-top slide-out-to-top",
	"slide-in-from-bottom slide-out-to-bottom slide-in-from-left slide-out-to-left",
	"slide-in-from-right slide-out-to-right stroke-dash stroke-offset stroke-miter stroke-opacity",
	"stroke-cap stroke-join",
];

/** The roots a leading `-` negates (`RootFacts.negates`). */
export const NEGATIVE_ROOT_NAMES: readonly string[] = [
	"m mx my mt mb ml mr ms me mbs mbe inset inset-x inset-y top bottom left right start end inset-s",
	"inset-e inset-bs inset-be scroll-m scroll-mx scroll-my scroll-mt scroll-mb scroll-ml scroll-mr",
	"scroll-ms scroll-me scroll-mbs scroll-mbe space-x space-y m-fluid mx-fluid my-fluid mt-fluid",
	"mb-fluid ml-fluid mr-fluid ms-fluid me-fluid mbs-fluid mbe-fluid inset-fluid inset-x-fluid",
	"inset-y-fluid top-fluid bottom-fluid left-fluid right-fluid start-fluid end-fluid tracking",
	"indent underline-offset bg-linear bg-conic outline-offset z order col col-start col-end row",
	"row-start row-end translate translate-x translate-y translate-z rotate rotate-x rotate-y",
	"rotate-z skew skew-x skew-y scale-x scale-y scale-z scale hue-rotate backdrop-hue-rotate",
	"mask-linear mask-conic zoom-in zoom-out spin-in spin-out",
];

/** The roots `<root>/<modifier>` is a class of (`RootFacts.bareModifier`). */
export const BARE_MODIFIER_ROOT_NAMES: readonly string[] = [
	"bg-conic bg-radial @container @anchor @anchor-to shadow",
];

/** The roots that read a modifier past a value as their own (`RootFacts.valueModifier`). */
export const VALUE_MODIFIER_ROOT_NAMES: readonly string[] = [
	"bg-linear bg-conic bg-radial",
];

/** The roots that read a colour, which a `color` hint asks for (`RootGroup.readsColor`). */
export const COLOR_ROOT_NAMES: readonly string[] = [
	"text decoration bg border border-x border-y border-t border-b border-l border-r border-s",
	"border-e border-bs border-be outline stroke fill accent caret divide from via to scrollbar-thumb",
	"scrollbar-track placeholder shadow inset-shadow text-shadow ring ring-offset inset-ring",
	"drop-shadow mask-linear-from mask-linear-to mask-radial-from mask-radial-to mask-conic-from",
	"mask-conic-to mask-t-from mask-t-to mask-r-from mask-r-to mask-b-from mask-b-to mask-l-from",
	"mask-l-to mask-x-from mask-x-to mask-y-from mask-y-to",
];

/** The border's side roots, whose values `ri()` reads as a width or a colour (utilities/sides.ts). */
export const BORDER_SIDE_ROOT_NAMES: readonly string[] = [
	"border-x border-y border-t border-b border-l border-r border-s border-e border-bs border-be",
];

/** The mask stop roots, whose values `ri()` reads as a position or a colour (utilities/effects/masks.ts). */
export const MASK_STOP_ROOT_NAMES: readonly string[] = [
	"mask-linear-from mask-linear-to mask-radial-from mask-radial-to mask-conic-from mask-conic-to",
	"mask-t-from mask-t-to mask-r-from mask-r-to mask-b-from mask-b-to mask-l-from mask-l-to",
	"mask-x-from mask-x-to mask-y-from mask-y-to",
];

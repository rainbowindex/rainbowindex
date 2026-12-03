"use client";

import { useState } from "react";
// Imported from the generated snapshot rather than from "rainbowindex". The
// bare import works too once `publishSnapshot` has run, but Next.js bundles the
// client boundary separately, so the module state a server-side `publishSnapshot`
// wrote is not always the state this component reads. The bound `ri` carries the
// theme with it and cannot be split from it.
import { ri } from "./rainbowindex-snapshot";

export function Toggle() {
	const [emphasised, setEmphasised] = useState(false);
	return (
		<button
			type="button"
			onClick={() => setEmphasised((v) => !v)}
			// The later `bg-brand-700` replaces `bg-brand-500` rather than sitting
			// beside it for source order to decide. Bound to the snapshot, `ri()`
			// also knows which `text-*` classes are sizes and which are colors;
			// with no theme it would guess, and warn once that it had (RI-2004).
			className={ri(
				"rounded-lg px-4 py-2 font-medium bg-brand-500 text-white",
				emphasised && "bg-brand-700",
			)}
		>
			{emphasised ? "Emphasised" : "Default"}
		</button>
	);
}

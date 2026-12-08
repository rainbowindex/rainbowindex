#!/usr/bin/env node

// `rainbowindex` — the command line, run in the folder the process runs in (cli/main.ts).

import { main } from "../cli/main.js";

void main(process.argv.slice(2), process.cwd()).then((code) => {
	process.exitCode = code;
});

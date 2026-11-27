// Driver: read every case from /input/cases.json, answer each with
// solve.js's run, write the answers in order to /output/answers.json.
import { setFlagsFromString } from "node:v8";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Same V8 tuning the house baseline runs under. It must be set before
// solve.js loads, so solve.js is imported dynamically below.
setFlagsFromString("--no-incremental-marking");

const { run } = await import("./solve.js");

type Case = { id: string; input: { old: string; new: string } };

// Outside the grader's container the harness sets these two; the
// container leaves them unset and the absolute paths are used.
const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const cases = JSON.parse(readFileSync(join(inputDir, "cases.json"), "utf8")) as Case[];
const answers = cases.map((c) => run(c.input));
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, "answers.json"), JSON.stringify(answers));

import {readCollection} from "../lib/dataset.js";
import {chessGames} from "../lib/orr.js";
import {writeFile} from "node:fs/promises";
import {benchmarkChess} from "../lib/chess-benchmark.js";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node tools/compare-chess.mjs INPUT.orr.zip REPORT_JSON");
const source = chessGames(await readCollection(input));
const report = benchmarkChess(source, {calibrationFrom: "2026-09-01", evaluateFrom: "2026-11-01"});
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report.models
  .map(({label, evaluation: {accuracy, logLoss, brier, decisiveAccuracy}}) => ({label, accuracy, logLoss, brier, decisiveAccuracy}))
  .sort((a, b) => b.accuracy - a.accuracy || (a.logLoss ?? Infinity) - (b.logLoss ?? Infinity)), null, 2));

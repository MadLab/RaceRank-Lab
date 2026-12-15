import {benchmark} from "../lib/benchmark.js";
import {parseDataset} from "../lib/race-data.js";

self.addEventListener("message", ({data: {source, label, details}}) => {
  try {
    const dataset = parseDataset(source);
    let pairs = 0;
    for (const race of dataset.races) {
      pairs += race.field.length * (race.field.length - 1) / 2;
    }
    const report = benchmark(dataset, {label, league: true, details: details === true && pairs < 160_000,
      onModel: model => self.postMessage({type: "progress", model})});
    if (!report.models[0].evaluation.pairs) throw new Error("The held-out races have no decisive comparisons. Try results with more race days and numbered finishes.");
    self.postMessage({type: "result", report});
  } catch (error) {
    self.postMessage({type: "error", message: error.message});
  }
});

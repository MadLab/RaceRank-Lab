import {initLeague} from "./league.js";

const $ = id => document.getElementById(id);
const modelStyles = new Map([
  ["glicko2", {label: "RaceRank", color: "#2453af", source: "https://github.com/MadLab/RaceRank"}],
  ["standard-glicko2", {label: "Glicko-2", color: "#13748c", source: "https://github.com/MadLab/glicko2"}],
  ["elo", {label: "Elo", color: "#087b66", source: "https://github.com/MadLab/Multiplayer-Elo"}],
  ["openskill", {label: "OpenSkill", color: "#9d4b11", source: "https://github.com/philihp/openskill.js"}],
  ["trueskill", {label: "TrueSkill", color: "#794ab0", source: "https://github.com/scttcper/ts-trueskill"}],
  ["glicko1", {label: "Glicko-1", color: "#ac3452", source: "https://github.com/MadLab/glicko2/tree/v0.2.0#glicko-1-in-javascript"}],
]);
const colors = [...modelStyles.values()].map(({color}) => color);
const colorFor = (id, index) => modelStyles.get(id)?.color ?? colors[index % colors.length];
const integer = new Intl.NumberFormat("en");
const pct = (value, digits = 1) => Number.isFinite(value) ? (value * 100).toFixed(digits) + "%" : "—";
const decimal = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const shortModel = id => modelStyles.get(id)?.label ?? id;
const buildRevision = new URL(import.meta.url).search;
const choices = [...document.querySelectorAll('input[name="dataset"]')];

let current;
let sequence = 0;
function node(tag, value) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  return el;
}
function modelName(id, label) {
  const source = modelStyles.get(id)?.source;
  if (!source) return node("span", label);
  const link = node("a", label);
  link.href = source;
  return link;
}
function definition(term, value) {
  const div = node("div");
  div.append(node("dt", term), node("dd", value));
  return div;
}
function opt(value, text) {
  const option = node("option", text);
  option.value = value;
  return option;
}
function table(id, headers, rows) {
  const el = $(id);
  el.tHead?.remove();
  for (const body of [...el.tBodies]) body.remove();
  const head = el.createTHead().insertRow();
  for (const header of headers) {
    const th = node("th", header);
    th.scope = "col";
    head.append(th);
  }
  const body = el.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
}

function drawCalibration(report) {
  const canvas = $("calibration");
  const {width, height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const left = 58, right = width - 18, top = 17, bottom = height - 34;
  const minimum = Math.min(.5, ...report.models.flatMap(model => model.evaluation.calibration.filter(b => b.pairs).map(b => b.accuracy)));
  const yMin = Math.floor(minimum * 10) / 10;
  const X = n => left + (right - left) * (n - .5) / .5;
  const Y = n => bottom - (bottom - top) * (n - yMin) / (1 - yMin);
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.font = "11px system-ui";
  ctx.fillStyle = "#4d5d70";
  ctx.strokeStyle = "#dce3eb";
  ctx.textAlign = "right";
  for (let i = Math.round(yMin * 10); i <= 10; i++) {
    const y = Y(i / 10);
    line(left, y, right, y);
    ctx.fillText(i * 10 + "%", left - 7, y + 4);
  }
  ctx.textAlign = "center";
  for (let i = 5; i <= 10; i++) ctx.fillText(i * 10 + "%", X(i / 10), bottom + 16);
  ctx.fillText("Predicted favorite win rate", (left + right) / 2, height - 2);
  ctx.save();
  ctx.translate(11, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Actual favorite win rate", 0, 0);
  ctx.restore();
  ctx.strokeStyle = "#697f99";
  ctx.setLineDash([4, 4]);
  line(X(.5), Y(.5), X(1), Y(1));
  ctx.setLineDash([]);
  report.models.forEach((model, i) => {
    const points = model.evaluation.calibration.filter(bin => bin.pairs);
    ctx.strokeStyle = ctx.fillStyle = colorFor(model.id, i);
    ctx.lineWidth = 2;
    points.forEach((point, j) => {
      const x = X(point.confidence), y = Y(point.accuracy);
      if (j) line(X(points[j - 1].confidence), Y(points[j - 1].accuracy), x, y);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fill();
    });
  });
}

function renderRace() {
  const race = current.races.find(row => row.id === $("race").value);
  if (!race) return;
  const models = current.models.map(model => [model.id, shortModel(model.id)]);
  const chosen = $("racer").value;
  const racers = [...race.racers[models[0][0]]].sort((a, b) => a.place - b.place);
  const visible = racers.filter(racer => !chosen || racer.id === chosen);
  const forModel = (id, model) => race.racers[model].find(row => row.id === id);
  table("race-table", ["Racer", "Actual", ...models.map(([, label]) => label)], visible.map(row => [
    row.id, row.place, ...models.map(([model]) => decimal(forModel(row.id, model).expectedPlace, 1)),
  ]));
  table("pair-table", ["Pair", "Finished ahead", ...models.map(([, label]) => label)], race.pairs
    .filter(pair => !chosen || pair.a === chosen || pair.b === chosen).slice(0, 10)
    .map(pair => [pair.a + " ahead of " + pair.b, pair.winner, ...models.map(([id]) => pct(pair.probabilities[id]))]));
  table("movement-table", ["Racer", ...models.map(([, label]) => label)], visible.map(row => [
    row.id, ...models.map(([model]) => {
      const {before, after} = forModel(row.id, model);
      return decimal(before, 1) + " → " + decimal(after, 1);
    }),
  ]));
}

function listRaces() {
  const racer = $("racer").value;
  const races = current.races.filter(row => !racer || row.racers[current.models[0].id].some(r => r.id === racer));
  races.sort((a, b) => b.disagreement - a.disagreement || a.day - b.day);
  $("race").replaceChildren(...races.map(row => opt(row.id, row.id + " · day " + row.day)));
  renderRace();
}

function compareAccuracy(a, b) {
  return (b.evaluation.accuracy ?? -1) - (a.evaluation.accuracy ?? -1)
    || (a.evaluation.logLoss ?? Infinity) - (b.evaluation.logLoss ?? Infinity);
}

function render(source, selected) {
  const report = {...source, models: [...source.models].sort(compareAccuracy)};
  current = report;
  $("dashboard").hidden = false;
  $("dataset-status").textContent = "";
  $("result-title").textContent = report.dataset.label;
  $("download-report").hidden = selected !== "local";
  const [first] = report.models;
  const lowestLoss = Math.min(...report.models.map(({evaluation}) => evaluation.logLoss ?? Infinity));
  const bestOdds = report.models.filter(({evaluation}) => evaluation.logLoss === lowestLoss).map(model => model.label);
  const mostAccurate = report.models.filter(({evaluation}) => evaluation.accuracy === first.evaluation.accuracy).map(model => model.label);
  const list = new Intl.ListFormat("en");
  $("result-finding").textContent = Number.isFinite(lowestLoss)
    ? `Highest accuracy · ${list.format(mostAccurate)} (${pct(first.evaluation.accuracy, 2)}). Lowest log loss · ${list.format(bestOdds)} (${decimal(lowestLoss, 4)}).`
    : "These results contained no decisive comparisons in the test period.";
  $("coverage").textContent = [
    integer.format(report.dataset.usable) + " results used",
    ...(report.protocol.qualifying ? [integer.format(report.protocol.qualifyingFields) + " with qualifying"] : []),
    integer.format(report.models[0].evaluation.races) + " results scored",
  ].join(" · ");
  $("scores").replaceChildren(...report.models.map((model, i) => {
    const {accuracy, logLoss, brier} = model.evaluation;
    const label = model.id === "openskill" ? shortModel(model.id) : model.label;
    const row = node("tr");
    const name = node("th");
    name.scope = "row";
    name.append(modelName(model.id, label));
    const reading = node("div");
    reading.className = "accuracy-reading";
    const track = node("span");
    track.className = "accuracy-track";
    track.setAttribute("aria-hidden", "true");
    const bar = node("span");
    bar.style.backgroundColor = colorFor(model.id, i);
    bar.style.width = Number.isFinite(accuracy) ? pct(accuracy, 4) : "0%";
    track.append(bar);
    reading.append(track, node("strong", pct(accuracy, 2)));
    const plotted = node("td");
    plotted.append(reading);
    row.append(name, plotted, node("td", decimal(logLoss, 4)), node("td", decimal(brier, 4)));
    return row;
  }));
  $("calibration-legend").replaceChildren(...report.models.map((model, i) => {
    const item = node("span"), dot = node("i");
    dot.style.setProperty("--model", colorFor(model.id, i));
    item.append(dot, modelName(model.id, shortModel(model.id)));
    return item;
  }));
  drawCalibration(report);
  table("calibration-table", ["Model", "Predicted win rate", "Actual win rate", "Pairs"], report.models.flatMap(model =>
    model.evaluation.calibration.filter(bin => bin.pairs).map(bin => [shortModel(model.id), pct(bin.confidence), pct(bin.accuracy), integer.format(bin.pairs)])));
  $("protocol").replaceChildren(
    definition("Dataset", report.dataset.label),
    definition("What the models learned from", (report.protocol.training === "each-main" ? "Separate finals when available" : "Results")
      + (report.protocol.qualifying ? " and prior qualifying where available" : "")),
    definition("How predictions were tested", "Predicted later races before seeing their results"),
    definition("Head-to-head predictions scored", integer.format(report.models[0].evaluation.pairs)),
  );
  const hasRaces = report.races?.length > 0;
  $("explorer").hidden = !hasRaces;
  if (hasRaces) {
    const names = new Set(report.races.flatMap(row => row.racers[report.models[0].id].map(r => r.id)));
    $("racer").replaceChildren(opt("", "All racers"), ...[...names].sort((a, b) => a.localeCompare(b)).map(name => opt(name, name)));
    listRaces();
  }

}

function checkReport(report) {
  if (report?.schemaVersion !== 1 || !report.dataset || !report.protocol || !Array.isArray(report.models) || !report.models.length
      || report.models.some(model => !model.settings || !Array.isArray(model.evaluation?.calibration))) {
    throw new Error("Open a version 1 JSON report saved from RaceRank Lab.");
  }
  return report;
}
function showError(error) {
  $("error").textContent = error.message;
  $("error").hidden = false;
}

async function loadReport(name) {
  const request = ++sequence;
  $("error").hidden = true;
  $("dashboard").hidden = true;
  $("dataset-status").textContent = "Loading results…";
  try {
    const response = await fetch("./reports/" + name + ".json" + buildRevision, {cache: "no-cache"});
    if (!response.ok) throw new Error("Could not load this comparison. Try refreshing the page or choosing another comparison.");
    const report = checkReport(await response.json());
    if (request === sequence) render(report, name);
  } catch (error) {
    if (request === sequence) {
      $("dataset-status").textContent = "";
      showError(error);
    }
  }
}

function showLocalReport(report) {
  for (const choice of choices) choice.checked = false;
  render(report, "local");
  $("result-title").focus();
}

$("open").addEventListener("change", async () => {
  const [file] = $("open").files;
  if (!file) return;
  const request = ++sequence;
  $("open").value = "";
  stopLeague();
  $("error").hidden = true;
  try {
    const report = checkReport(JSON.parse(await file.text()));
    if (request !== sequence) return;
    showLocalReport(report);
  } catch {
    if (request === sequence) {
      if ($("dashboard").hidden) $("coverage").textContent = "";
      showError(new Error("Could not open this file. Choose a JSON report saved from RaceRank Lab."));
    }
  }
});
$("racer").addEventListener("change", listRaces);
$("race").addEventListener("change", renderRace);
$("download-report").addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = "racerank-report.json";
  link.href = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], {type: "application/json"}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
new ResizeObserver(() => { if (current) drawCalibration(current); }).observe($("calibration"));
const stopLeague = initLeague(report => {
  ++sequence;
  $("error").hidden = true;
  showLocalReport(report);
});

for (const choice of choices) {
  choice.addEventListener("change", () => {
    stopLeague();
    loadReport(choice.value);
  });
}
const params = new URLSearchParams(location.search);
const oldExamples = {"f1-recent": "f1", "f1-full": "f1", "rowing-worlds": "rowing"};
const requested = params.get("study") || oldExamples[params.get("example")];
const initial = choices.find(choice => choice.value === (requested === "f1-recent" ? "f1" : requested))
  || choices.find(choice => choice.defaultChecked);
initial.checked = true;
loadReport(initial.value);

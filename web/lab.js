import {initLeague} from "./league.js";
import {exampleBundlePath, exampleReportFiles} from "../lib/example-reports.js";
import {calibrationView} from "../lib/calibration.js";

const $ = id => document.getElementById(id);
const raceRankRed = "#b42336";
const proprietaryBlack = "#000000";
const coinFlip = {id: "coin-flip", label: "Coin flip", evaluation: {accuracy: 0.5, logLoss: Math.LN2, brier: 0.25}};
const modelStyles = new Map([
  ["glicko2", {label: "RaceRank", color: raceRankRed, access: "Open source", source: "https://github.com/MadLab/RaceRank"}],
  ["standard-glicko2", {label: "Glicko-2", color: "#006ba6", pattern: "dashed", access: "Open source", source: "https://github.com/MadLab/glicko2"}],
  ["elo", {label: "Elo", color: "#216c39", access: "Open source", source: "https://github.com/MadLab/Multiplayer-Elo"}],
  ["elo-mmr", {label: "Elo-MMR", color: "#915a16", pattern: "dotted", access: "Open source", source: "https://github.com/chad3814/elo-mmr"}],
  ["bradley-terry", {label: "Bradley–Terry", color: "#7257b5", pattern: "dashed", access: "Open source",
    source: "https://github.com/willcoffey/bradley-terry/tree/5d48a4763d29ffe00b5d4a8fd49fbe1e859be01f"}],
  ["whole-history-rating", {label: "Whole-History Rating", color: "#007e78", pattern: "dotted", access: "Open source",
    source: "https://github.com/pfmonville/whole_history_rating/tree/83ea2af052818facd8444d57c13d47f776487971"}],
  ["springrank", {label: "SpringRank", color: "#6c6722", pattern: "dashed", access: "Open source",
    source: "https://github.com/MadLab/springrank-js/tree/a61f28015620eb92cbbead827c93a8caaec44e45"}],
  ["kickscore", {label: "KickScore", color: "#a33176", access: "Open source",
    source: "https://github.com/lucasmaystre/kickscore/tree/078898901de05740c83864416c397929517c2264"}],
  ["openskill", {label: "OpenSkill", color: "#ba5000", pattern: "dashed", access: "Open source", source: "https://github.com/philihp/openskill.js"}],
  ["trueskill", {label: "TrueSkill", color: "#153b75", pattern: "dotted", access: "Open source", source: "https://github.com/scttcper/ts-trueskill"}],
  ["glicko1", {label: "Glicko-1", color: "#536171", pattern: "dotted", access: "Open source",
    source: "https://github.com/MadLab/glicko2/tree/v0.2.0#glicko-1-in-javascript"}],
  ["racerank-pro", {label: "RaceRank Pro", color: proprietaryBlack, access: "Proprietary", source: "https://racerank.ing/"}],
  [coinFlip.id, {color: "#69717a", access: "Baseline"}],
  ["chess-always-draw", {label: "Always draw", color: "#69717a", access: "Baseline"}],
  ["chess-outcome-rate", {label: "Earlier outcome rates", color: "#536171", pattern: "dashed", access: "Baseline"}],
]);
const linePatterns = {dashed: [7, 4], dotted: [2, 4]};
const colors = [...modelStyles.values()].map(({color}) => color);
const colorFor = (id, index) => modelStyles.get(id)?.color ?? colors[index % colors.length];
const integer = new Intl.NumberFormat("en");
const benchmarkDate = new Intl.DateTimeFormat("en", {dateStyle: "medium", timeZone: "UTC"});
const count = (value, unit) => `${integer.format(value)} ${unit}${value === 1 ? "" : "s"}`;
const pct = (value, digits = 1) => Number.isFinite(value) ? (value * 100).toFixed(digits) + "%" : "—";
const decimal = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const shortModel = id => modelStyles.get(id)?.label ?? id;
const buildRevision = new URL(import.meta.url).search;
const choices = [...document.querySelectorAll('input[name="dataset"]')];
const exampleReports = new Map();
const exampleRequests = new Map();
const reportSources = new Map([
  ["f1", ["View F1DB data", "https://github.com/f1db/f1db/releases/tag/v2026.23.0"]],
  ["climbing", ["View World Climbing results", "https://www.worldclimbing.com/calendar"]],
  ["skating", ["View ISU results", "https://live.isuresults.eu/"]],
  ["rowing", ["View Rowing World Championships data", "https://github.com/lindig/rowing-championships/tree/1a69e30c07c8b7c454e8aa28c5c13bd84ba40c79"]],
  ["cubing", ["View World Cube Association results", "https://www.worldcubeassociation.org/export/results"]],
  ["sprinting", ["View OpenTrack National Athletics League results", "https://data.opentrack.run/en-gb/o/GBR/NAL/"]],
  ["swimming", ["View International Swimming League results", "https://isl.global/archives"]],
  ["chess", ["View Lichess Broadcast results", "https://database.lichess.org/#broadcasts"]],
]);
const scoreButtons = [...document.querySelectorAll(".score-chart button[data-score]")];
const scoreMetrics = {
  accuracy: {direction: "descending"},
  logLoss: {direction: "ascending"},
  brier: {direction: "ascending"},
};

let current;
let sequence = 0;
let renderedStudy;
let chartLines = [];
let hoveredModel, focusedModel, pinnedModel, highlightedModel;
let scoreSort = {metric: "accuracy", direction: "descending"};
let accuracyScale = "zoomed";
function node(tag, value) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  return el;
}
function modelName(id, label, source = modelStyles.get(id)?.source) {
  if (id === coinFlip.id) {
    const name = node("button", label);
    name.type = "button";
    name.className = "coin-toss";
    name.title = "Source: your own wallet";
    name.addEventListener("click", () => {
      name.querySelector(".coin-emoji")?.remove();
      const coin = node("span", "🪙");
      coin.className = "coin-emoji";
      coin.setAttribute("aria-hidden", "true");
      coin.addEventListener("animationend", () => coin.remove(), {once: true});
      name.append(coin);
    });
    return name;
  }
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
const isChess = report => report?.protocol.outcomes === "chess-wdl";

// The zoomed scale ends at the best score and starts below the worst one, so
// every model keeps a visible bar. It always covers at least five points.
function zoomedRange(values) {
  const top = Math.max(...values), lowest = Math.min(...values);
  const width = Math.max(0.05, (top - lowest) / 0.95);
  const bottom = Math.max(0, top - width);
  return {bottom, top: bottom + width};
}
function opt(value, text) {
  const option = node("option", text);
  option.value = value;
  return option;
}
function clearRows(el) {
  el.tHead?.remove();
  for (const body of [...el.tBodies]) body.remove();
}

function table(id, headers, rows) {
  const el = $(id);
  clearRows(el);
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
  const chess = isChess(report);
  const {series, x, y} = report.chart;
  const X = n => left + (right - left) * (n - x.min) / (x.max - x.min);
  const Y = n => bottom - (bottom - top) * (n - y.min) / (y.max - y.min);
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
  for (let tick = y.min; tick <= y.max; tick += y.step) {
    line(left, Y(tick), right, Y(tick));
    ctx.fillText(tick + "%", left - 7, Y(tick) + 4);
  }
  ctx.textAlign = "center";
  const dx = (right - left) * x.step / (x.max - x.min) < 31 ? 2 * x.step : x.step;
  for (let tick = Math.ceil(x.min / dx) * dx; tick <= x.max; tick += dx) {
    ctx.fillText(tick + "%", X(tick), bottom + 16);
  }
  ctx.fillText(chess ? "Confidence in picked outcome" : "Predicted favorite win rate", (left + right) / 2, height - 2);
  ctx.save();
  ctx.translate(11, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(chess ? "Actual outcome accuracy" : "Actual favorite win rate", 0, 0);
  ctx.restore();
  ctx.strokeStyle = "#8995a5";
  ctx.setLineDash([4, 4]);
  line(X(x.min), Y(x.min), X(x.max), Y(x.max));
  chartLines = series.map(({id, runs}, index) => ({
    id, color: colorFor(id, index), pattern: modelStyles.get(id)?.pattern,
    runs: runs.map(run => run.map(bin => ({x: X(bin.confidence * 100), y: Y(bin.accuracy * 100)}))),
  }));
  const ordered = [...chartLines].sort((a, b) => Number(a.id === highlightedModel) - Number(b.id === highlightedModel));
  for (const {id, color, pattern, runs} of ordered) {
    const highlighted = id === highlightedModel;
    ctx.globalAlpha = highlightedModel && !highlighted ? 0.2 : 1;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = highlighted ? 3.5 : 2;
    ctx.setLineDash(linePatterns[pattern] ?? []);
    for (const points of runs) {
      if (points.length > 1) {
        ctx.beginPath();
        points.forEach(({x, y}, index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.stroke();
      }
      for (const {x, y} of points) {
        ctx.beginPath();
        ctx.arc(x, y, highlighted ? 4.5 : 3, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
}

function updateHighlight() {
  const active = hoveredModel ?? focusedModel ?? pinnedModel;
  for (const button of $("calibration-legend").children) {
    button.toggleAttribute("data-highlighted", button.dataset.model === active);
    button.setAttribute("aria-pressed", String(button.dataset.model === pinnedModel));
  }
  if (active === highlightedModel) return;
  highlightedModel = active;
  if (current) drawCalibration(current);
}

function renderCalibrationLegend(models) {
  hoveredModel = focusedModel = pinnedModel = highlightedModel = undefined;
  $("calibration-legend").replaceChildren(...models.map((model, index) => {
    const button = node("button"), sample = node("span");
    button.type = "button";
    button.dataset.model = model.id;
    button.setAttribute("aria-pressed", "false");
    sample.className = "legend-line";
    sample.style.setProperty("--model", colorFor(model.id, index));
    sample.style.setProperty("--pattern", modelStyles.get(model.id)?.pattern ?? "solid");
    sample.setAttribute("aria-hidden", "true");
    button.append(sample, node("span", shortModel(model.id)));
    button.addEventListener("pointerenter", event => {
      if (event.pointerType !== "touch") hoveredModel = model.id;
      updateHighlight();
    });
    button.addEventListener("pointerleave", () => {
      hoveredModel = undefined;
      updateHighlight();
    });
    button.addEventListener("focus", () => {
      if (button.matches(":focus-visible")) focusedModel = model.id;
      updateHighlight();
    });
    button.addEventListener("blur", () => {
      focusedModel = undefined;
      updateHighlight();
    });
    button.addEventListener("click", () => {
      pinnedModel = pinnedModel === model.id ? undefined : model.id;
      updateHighlight();
    });
    return button;
  }));
}

function renderCalibration(report, zoomed = true) {
  const chess = isChess(report);
  report.chart = calibrationView(report.models, {chess, zoomed});
  $("calibration-scale").hidden = !chess;
  $("calibration").setAttribute("aria-describedby", chess ? "calibration-help calibration-note" : "calibration-help");
  $("calibration-note").textContent = report.chart.zoomed
    ? "Rating models only, with at least 10 games per dot. Full range includes smaller groups and both baselines."
    : "All groups and baselines. Dots with fewer than 10 games stand alone.";
  for (const button of $("calibration-scale").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.range === (report.chart.zoomed ? "zoomed" : "full")));
  }
  renderCalibrationLegend(report.chart.series);
  drawCalibration(report);
}

for (const button of $("calibration-scale").querySelectorAll("button")) {
  button.addEventListener("click", () => {
    if (current && isChess(current) && button.getAttribute("aria-pressed") !== "true") {
      renderCalibration(current, button.dataset.range === "zoomed");
    }
  });
}

function chartModelAt(x, y) {
  let bestDistance = 8;
  let nearest;
  for (const {id, runs} of chartLines) for (const points of runs) {
    for (const [index, point] of points.entries()) {
      const previous = points[Math.max(0, index - 1)];
      const dx = point.x - previous.x, dy = point.y - previous.y;
      const length = dx ** 2 + dy ** 2;
      const fraction = length ? Math.max(0, Math.min(1, ((x - previous.x) * dx + (y - previous.y) * dy) / length)) : 0;
      const distance = Math.hypot(x - previous.x - fraction * dx, y - previous.y - fraction * dy);
      if (distance < bestDistance) {
        nearest = id;
        bestDistance = distance;
      }
    }
  }
  return nearest;
}

function renderRace() {
  const race = current.races.find(row => row.id === $("race").value);
  if (!race) return;
  const models = current.models.filter(model => race.racers[model.id]).map(model => [model.id, shortModel(model.id)]);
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

const raceField = race => Object.values(race.racers)[0];

function listRaces() {
  const racer = $("racer").value;
  const races = current.races.filter(row => !racer || raceField(row).some(r => r.id === racer));
  races.sort((a, b) => b.disagreement - a.disagreement || a.day - b.day);
  $("race").replaceChildren(...races.map(row => opt(row.id, row.id + " · day " + row.day)));
  renderRace();
}

function compareScores(a, b, metric, direction) {
  const left = a.evaluation[metric], right = b.evaluation[metric];
  const leftMissing = !Number.isFinite(left), rightMissing = !Number.isFinite(right);
  if (leftMissing || rightMissing) return Number(leftMissing) - Number(rightMissing);
  return direction === "ascending" ? left - right : right - left;
}

function scorePositions(models, metric) {
  const positions = new Map();
  const ranked = [...models].sort((a, b) => compareScores(a, b, metric, scoreMetrics[metric].direction));
  let previous, position;
  for (const [index, model] of ranked.entries()) {
    const value = model.evaluation[metric];
    if (!Number.isFinite(value)) break;
    if (value !== previous) position = index + 1;
    positions.set(model.id, position);
    previous = value;
  }
  return positions;
}

function showScorePosition(row, position) {
  const cell = row.cells[0];
  cell.textContent = position ?? "—";
  if (position === undefined) cell.setAttribute("aria-label", "Unranked");
  else cell.removeAttribute("aria-label");
  row.toggleAttribute("data-leader", position === 1);
}

function renderScores(models, reorder = false) {
  const {metric, direction} = scoreSort;
  for (const button of scoreButtons) {
    if (button.dataset.score === metric) button.parentElement.setAttribute("aria-sort", direction);
    else button.parentElement.removeAttribute("aria-sort");
  }
  const ordered = models.map((model, index) => ({model, index}))
    .sort((a, b) => compareScores(a.model, b.model, metric, direction));
  // The coin flip belongs to the 50–100% scale, where its bar starts.
  const shown = accuracyScale === "half" ? models : models.filter(model => model.id !== coinFlip.id);
  const positions = scorePositions(shown, metric);
  const body = $("scores");
  if (reorder) {
    const byModel = new Map([...body.rows].map(row => [row.dataset.model, row]));
    const rows = ordered.map(({model}) => byModel.get(model.id));
    for (const row of rows) {
      showScorePosition(row, positions.get(row.dataset.model));
      row.hidden = row.dataset.model === coinFlip.id && accuracyScale !== "half";
    }
    body.append(...rows);
    return;
  }
  const accuracies = models.filter(model => model.id !== coinFlip.id).map(({evaluation}) => evaluation.accuracy).filter(Number.isFinite);
  const zoomed = accuracies.length ? zoomedRange(accuracies) : {bottom: 0, top: 1};
  const barWidth = (value, bottom, top) => Number.isFinite(value)
    ? pct(Math.min(1, Math.max(0, (value - bottom) / (top - bottom))), 4) : "0%";
  body.replaceChildren(...ordered.map(({model, index}) => {
    const {accuracy, logLoss, brier} = model.evaluation;
    const label = model.id === "openskill" ? shortModel(model.id) : model.label;
    const row = node("tr");
    row.dataset.model = model.id;
    const name = node("th");
    name.scope = "row";
    name.id = `score-model-${model.id}`;
    name.append(modelName(model.id, label, model.source));
    const accessType = modelStyles.get(model.id)?.access;
    if (accessType) {
      const access = node("small", accessType);
      access.className = "model-access";
      name.append(access);
    }
    const reading = node("div");
    reading.className = "accuracy-reading";
    const track = node("span");
    track.className = "accuracy-track";
    track.setAttribute("aria-hidden", "true");
    const bar = node("span");
    bar.style.backgroundColor = colorFor(model.id, index);
    bar.style.setProperty("--zoomed-accuracy", barWidth(accuracy, zoomed.bottom, zoomed.top));
    bar.style.setProperty("--half-accuracy", barWidth(accuracy, 0.5, 1));
    bar.style.setProperty("--full-accuracy", barWidth(accuracy, 0, 1));
    track.append(bar);
    reading.append(track, node("strong", pct(accuracy, 2)));
    const plotted = node("td");
    plotted.append(reading);
    const position = node("td");
    position.className = "score-position";
    position.setAttribute("headers", `position-heading ${name.id}`);
    row.append(position, name, plotted, node("td", decimal(logLoss, 4)), node("td", decimal(brier, 4)));
    showScorePosition(row, positions.get(model.id));
    row.hidden = !shown.includes(model);
    return row;
  }));
}

function renderModelComparison(report) {
  const chess = isChess(report);
  report.scores = chess ? report.models : [...report.models, coinFlip];
  renderScores(report.scores);
  renderCalibration(report);
  const headings = chess ? ["Model", "Confidence in picked outcome", "Actual outcome accuracy", "Games"]
    : ["Model", "Predicted win rate", "Actual win rate", "Pairs"];
  table("calibration-table", headings, report.models.flatMap(model =>
    model.evaluation.calibration.filter(bin => bin.pairs).map(bin => [shortModel(model.id), pct(bin.confidence), pct(bin.accuracy), integer.format(bin.pairs)])));
}

function renderTimeline(timeline) {
  const panel = $("benchmark-timeline");
  const track = $("timeline-track");
  const phases = $("timeline-phases");
  const cutoff = $("timeline-cutoff");
  panel.hidden = !timeline;
  if (!timeline) {
    track.replaceChildren();
    phases.replaceChildren();
    cutoff.replaceChildren();
    panel.style.removeProperty("--timeline-columns");
    return;
  }
  const {phases: windows, relativeDates, unit} = timeline;
  const [learn, predict] = windows;
  const resultUnit = unit === "game" ? "game" : "race";
  const names = {learn: "Learn", predict: "Predict"};
  if (relativeDates) {
    cutoff.textContent = `on race day ${integer.format(learn.days + 1)}`;
  } else {
    const time = node("time", benchmarkDate.format(new Date(predict.firstDate)));
    time.dateTime = predict.firstDate;
    cutoff.replaceChildren(time);
  }
  panel.style.setProperty("--timeline-columns", windows.map(({days}) => `minmax(0, ${days}fr)`).join(" "));
  track.replaceChildren(...windows.map(({kind}) => {
    const segment = node("span");
    segment.dataset.phase = kind;
    return segment;
  }));
  phases.replaceChildren(...windows.map(({kind, firstDate, lastDate, days, results}) => {
    const phase = node("div");
    phase.dataset.phase = kind;
    phase.append(node("dt", names[kind]));
    if (!relativeDates) phase.append(node("dd", benchmarkDate.formatRange(new Date(firstDate), new Date(lastDate))));
    const resultCount = count(results, resultUnit);
    phase.append(node("dd", days === results ? resultCount : `${count(days, "date")} · ${resultCount}`));
    return phase;
  }));
}

function render(source, sport) {
  const report = {...source, models: [...source.models].sort((a, b) => compareScores(a, b, "accuracy", "descending")
    || compareScores(a, b, "logLoss", "ascending"))};
  current = report;
  const chess = isChess(report);
  $("race-score-method").hidden = chess;
  $("chess-score-method").hidden = !chess;
  $("calibration-help").textContent = chess
    ? "Each dot groups games where the model gave similar odds to its top pick. On the dashed line, those odds match how often it was right."
    : "Each dot groups predictions with similar odds. If favorites given an 80% chance won 80% of the time, the dot lands on the dashed line. Above the line, the model was too cautious. Below it, the model was too confident.";
  $("calibration").setAttribute("aria-label", chess ? "Confidence in picked outcome and actual accuracy" : "Predicted and actual favorite win rates");
  $("dashboard").hidden = false;
  $("result-title").textContent = report.dataset.label;
  const [sourceLabel, sourceUrl] = reportSources.get(sport) ?? [];
  const sourceLink = $("comparison-source-link");
  sourceLink.textContent = sourceLabel ?? "";
  if (sourceUrl) sourceLink.href = sourceUrl;
  else sourceLink.removeAttribute("href");
  $("comparison-source").hidden = !sourceUrl;
  const hasRaceRankPro = report.models.some(model => model.id === "racerank-pro");
  $("racerank-pro").hidden = !hasRaceRankPro;
  const {timeline: split, evaluationRaces} = report.protocol;
  const timeline = split?.phases?.length === 2 ? split : undefined;
  const earlier = report.dataset.usable - evaluationRaces;
  const {races: scored, pairs} = report.models[0].evaluation;
  const chessOutcomes = chess ? report.models.find(model => model.evaluation.outcomes).evaluation.outcomes : undefined;
  if (chess) {
    const draws = `${count(chessOutcomes.draw, "draw")} (${pct(chessOutcomes.draw / scored)})`;
    $("coverage").textContent = timeline
      ? `The ${count(scored, "scored game")} included ${draws}.`
      : `The models started with ${count(earlier, "earlier game")}. We scored ${count(scored, "later game")}, including ${draws}.`;
  } else {
    $("coverage").textContent = timeline
      ? `In ${integer.format(timeline.previouslySeenPairs)} of ${integer.format(timeline.pairs)} scored head-to-head comparisons (${pct(timeline.previouslySeenPairs / timeline.pairs)}), both competitors had earlier results in their rating pool.`
      : `The models started with ${count(earlier, "earlier result")}. We scored their predictions on ${count(scored, "later result")}.`;
  }
  if (sport === "fpv" && timeline) {
    $("coverage").textContent = `Pilots qualified with at least 20 race days before scoring began. Of ${integer.format(timeline.pairs)} scored matchups, ${integer.format(timeline.rematches)} were rematches.`;
  }
  renderTimeline(timeline);
  renderModelComparison(report);
  const predictionProtocol = [];
  if (!timeline) {
    predictionProtocol.push(definition("How predictions were tested", `Predicted every ${chess ? "game" : "race"} on a date before using any results from that date.`));
  } else if (!chess) {
    predictionProtocol.push(definition("Model settings", report.models.some(m => m.id === "racerank-pro")
      ? "RaceRank and RaceRank Pro were tuned for this sport, and we kept their most accurate settings. The other models use their published benchmark settings. Settings stayed fixed within each run."
      : "Settings stayed fixed after the cutoff."));
  }
  const protocol = chess ? [
    definition("Dataset", `${report.dataset.source?.name ?? "Lichess Broadcasts"}. Classical games with two FIDE IDs and published ratings of at least 2300.`),
    definition("What the models learned from", "Previous game results. Bradley–Terry counted draws as half-wins. SpringRank, Whole-History Rating, KickScore and RaceRank Pro updated ratings on decisive games."),
    definition("Draw and color calibration", "All rating models used the same calibration method for draws and White’s advantage, fitted before scoring began."),
    ...predictionProtocol,
    definition("Scored outcomes", `${count(chessOutcomes.white, "White win")}, ${count(chessOutcomes.draw, "draw")}, ${count(chessOutcomes.black, "Black win")}`),
  ] : [
    definition("Dataset", report.dataset.label),
    definition("What the models learned from", (report.protocol.training === "each-main" ? "Separate finals when available" : "Earlier finishing orders in the same rating pool")
        + (report.protocol.qualifying ? " and prior qualifying where available" : "")),
    ...predictionProtocol,
    definition("Head-to-head predictions scored", integer.format(pairs)),
  ];
  if (timeline) {
    const share = value => `${integer.format(value)} of ${count(timeline.pairs, chess ? "game" : "comparison")} (${pct(value / timeline.pairs)})`;
    if (chess) protocol.push(definition("Both players had earlier results", share(timeline.previouslySeenPairs)));
    if (timeline.rematches != null) protocol.push(definition("Competitors had already faced each other", share(timeline.rematches)));
  }
  $("protocol").replaceChildren(...protocol);
  const hasRaces = report.races?.length > 0;
  $("explorer").hidden = !hasRaces;
  if (hasRaces) {
    const names = new Set(report.races.flatMap(row => raceField(row).map(r => r.id)));
    $("racer").replaceChildren(opt("", "All racers"), ...[...names].sort((a, b) => a.localeCompare(b)).map(name => opt(name, name)));
    listRaces();
  }
}

function checkReport(report) {
  if (report?.schemaVersion !== 1 || !report.dataset || !report.protocol || !Array.isArray(report.models) || !report.models.length
      || report.models.some(model => !model.settings || !Array.isArray(model.evaluation?.calibration))) {
    throw new Error("This comparison uses an unsupported format.");
  }
  return report;
}

async function fetchExampleJson(path) {
  const response = await fetch(`./${path}${buildRevision}`, {cache: "no-cache"});
  if (!response.ok) throw new Error("Could not load this comparison. Try refreshing the page or choosing another comparison.");
  return response.json();
}

const bundledExamples = fetchExampleJson(exampleBundlePath).then(bundle => {
  const entries = Object.keys(exampleReportFiles).map(name => [name, checkReport(bundle?.[name])]);
  for (const [name, report] of entries) exampleReports.set(name, report);
}).catch(() => {
  // The selected comparison can still load from its standalone report.
});

function showError(error) {
  $("error").textContent = error.message;
  $("error").hidden = false;
}

function setReportLoading(label = "") {
  const loading = Boolean(label);
  $("dashboard").hidden = !loading && !current;
  $("dashboard").setAttribute("aria-busy", String(loading));
  $("report-placeholder").hidden = !loading;
  $("scores").setAttribute("aria-hidden", String(loading));
  for (const button of scoreButtons) button.disabled = loading;
  $("dataset-status").textContent = label;
}

function getStandaloneExample(name) {
  const existing = exampleRequests.get(name);
  if (existing) return existing;
  const request = fetchExampleJson(`reports/${exampleReportFiles[name]}.json`)
    .then(checkReport)
    .then(report => {
      exampleReports.set(name, report);
      return report;
    })
    .finally(() => exampleRequests.delete(name));
  exampleRequests.set(name, request);
  return request;
}

async function loadReport(choice, initialAnchor) {
  const request = ++sequence;
  const name = choice.value;
  $("error").hidden = true;
  let report = exampleReports.get(name);
  if (!report) setReportLoading(`Loading ${choice.labels[0].textContent.trim()} results…`);
  try {
    if (!report) {
      await bundledExamples;
      if (request !== sequence) return;
      report = exampleReports.get(name) ?? await getStandaloneExample(name);
    }
    if (request === sequence) {
      render(report, name);
      renderedStudy = name;
      setReportLoading();
      initialAnchor?.scrollIntoView();
    }
  } catch (error) {
    if (request === sequence) {
      setReportLoading();
      for (const option of choices) option.checked = option.value === renderedStudy;
      showError(error);
    }
  }
}

$("racer").addEventListener("change", listRaces);
$("race").addEventListener("change", renderRace);
const scaleButtons = [...document.querySelectorAll(".accuracy-scale button[data-scale]")];
for (const button of scaleButtons) {
  button.addEventListener("click", () => {
    const {scale} = button.dataset;
    accuracyScale = scale;
    button.closest("table").dataset.scale = scale;
    for (const other of scaleButtons) other.setAttribute("aria-pressed", String(other === button));
    if (current) renderScores(current.scores, true);
  });
}
for (const button of scoreButtons) {
  button.addEventListener("click", () => {
    if (!current) return;
    const metric = button.dataset.score;
    const direction = metric === scoreSort.metric
      ? (scoreSort.direction === "ascending" ? "descending" : "ascending")
      : scoreMetrics[metric].direction;
    scoreSort = {metric, direction};
    renderScores(current.scores, true);
  });
}
$("calibration").addEventListener("pointermove", event => {
  if (event.pointerType === "touch") return;
  const bounds = event.currentTarget.getBoundingClientRect();
  hoveredModel = chartModelAt(event.clientX - bounds.left, event.clientY - bounds.top);
  updateHighlight();
});
$("calibration").addEventListener("pointerleave", () => {
  hoveredModel = undefined;
  updateHighlight();
});
new ResizeObserver(() => { if (current) drawCalibration(current); }).observe($("calibration"));
const stopLeague = initLeague(report => {
  ++sequence;
  renderedStudy = undefined;
  $("error").hidden = true;
  for (const choice of choices) choice.checked = false;
  render(report);
  setReportLoading();
  $("result-title").focus();
}, model => {
  current.models.push(model);
  renderModelComparison(current);
}, () => {
  // A new file may fail validation, or may have too few days for a comparison.
  // Release the old forecast data immediately, including rows in closed details.
  ++sequence;
  current = undefined;
  renderedStudy = undefined;
  for (const choice of choices) choice.checked = false;
  $("result-title").textContent = "";
  renderTimeline();
  $("protocol").replaceChildren();
  $("explorer").hidden = true;
  $("race").replaceChildren();
  $("racer").replaceChildren();
  for (const id of ["race-table", "pair-table", "movement-table"]) {
    clearRows($(id));
  }
  setReportLoading();
});

for (const choice of choices) {
  choice.addEventListener("change", () => {
    stopLeague();
    choice.checked = true;
    loadReport(choice);
  });
}
const params = new URLSearchParams(location.search);
const oldExamples = {"f1-recent": "f1", "f1-full": "f1", "rowing-worlds": "rowing"};
const requested = params.get("study") || oldExamples[params.get("example")];
const initial = choices.find(choice => choice.value === (requested === "f1-recent" ? "f1" : requested))
  || choices.find(choice => choice.defaultChecked);
initial.checked = true;
const initialAnchor = document.getElementById(location.hash.slice(1));
loadReport(initial, $("dashboard").contains(initialAnchor) ? initialAnchor : undefined);

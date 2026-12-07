const $ = id => document.getElementById(id);
const colors = ["#2453af", "#087b66", "#9d4b11", "#794ab0"];
const integer = new Intl.NumberFormat("en");
const pct = value => Number.isFinite(value) ? (value * 100).toFixed(1) + "%" : "—";
const decimal = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const shortModel = id => ({glicko2: "Glicko-2", elo: "Elo", openskill: "OpenSkill", trueskill: "TrueSkill"}[id] ?? id);

let current;
let sequence = 0;
function node(tag, value) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  return el;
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
  const left = 42, right = width - 15, top = 17, bottom = height - 34;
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
  ctx.fillText("Model confidence", (left + right) / 2, height - 2);
  ctx.strokeStyle = "#697f99";
  ctx.setLineDash([4, 4]);
  line(X(.5), Y(.5), X(1), Y(1));
  ctx.setLineDash([]);
  report.models.forEach((model, i) => {
    const points = model.evaluation.calibration.filter(bin => bin.pairs);
    ctx.strokeStyle = ctx.fillStyle = colors[i % colors.length];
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
  table("pair-table", ["Pair", "Winner", ...models.map(([, label]) => label)], race.pairs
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

function render(report) {
  current = report;
  $("dashboard").hidden = false;
  $("coverage").textContent = [
    integer.format(report.dataset.events) + " source events",
    integer.format(report.dataset.usable) + " usable class results",
    integer.format(report.protocol.evaluationRaces) + " evaluated",
  ].join(" · ");
  $("scores").replaceChildren(...report.models.map((model, i) => {
    const div = node("article");
    div.className = "score";
    div.style.setProperty("--model", colors[i % colors.length]);
    const metrics = node("dl");
    metrics.append(definition("Accuracy", pct(model.evaluation.accuracy)), definition("Brier score", decimal(model.evaluation.brier)));
    div.append(node("h3", model.label), node("strong", decimal(model.evaluation.logLoss)),
      node("small", "Log loss · lower is better"), metrics);
    return div;
  }));
  $("calibration-legend").replaceChildren(...report.models.map((model, i) => {
    const item = node("span"), dot = node("i");
    dot.style.setProperty("--model", colors[i % colors.length]);
    item.append(dot, node("span", shortModel(model.id)));
    return item;
  }));
  drawCalibration(report);
  table("calibration-table", ["Model", "Confidence", "Favorite won", "Pairs"], report.models.flatMap(model =>
    model.evaluation.calibration.filter(bin => bin.pairs).map(bin => [shortModel(model.id), pct(bin.confidence), pct(bin.accuracy), integer.format(bin.pairs)])));
  $("protocol").replaceChildren(
    definition("Dataset", report.dataset.version ? report.dataset.label + " · " + report.dataset.version : report.dataset.label),
    definition("Training input", report.protocol.training === "each-main" ? "Separate mains when available" : "Class-wide finishing order"),
    definition("Evaluation", "Later dates, predicted before results"),
    definition("Scored comparisons", integer.format(report.models[0].evaluation.pairs)),
  );
  const hasRaces = report.races?.length > 0;
  $("explorer").hidden = !hasRaces;
  $("aggregate").hidden = hasRaces;
  if (hasRaces) {
    const names = new Set(report.races.flatMap(row => row.racers[report.models[0].id].map(r => r.id)));
    $("racer").replaceChildren(opt("", "All racers"), ...[...names].sort((a, b) => a.localeCompare(b)).map(name => opt(name, name)));
    listRaces();
  }
  $("versions").textContent = report.models.map(model => {
    const settings = Object.entries(model.settings).map(([key, value]) => key + " " + decimal(value, value % 1 ? 3 : 0));
    return model.version + " (" + settings.join(", ") + ")";
  }).join(" · ");
  const isArchive = $("report").value === "archive-summary";
  const isSample = $("report").value === "sample" || $("report").value === "sample-split";
  $("command").textContent = "npm run compare --" + (isSample ? "" : " ./dataset.json")
    + (isArchive ? ' --summary --label "Historical archive" --data-version archive-v1' : "")
    + " --training " + report.protocol.training + " --output report.json";
  $("copied").textContent = "";
}

function checkReport(report) {
  if (report?.schemaVersion !== 1 || !report.dataset || !report.protocol || !Array.isArray(report.models) || !report.models.length
      || report.models.some(model => !model.settings || !Array.isArray(model.evaluation?.calibration))) {
    throw new Error("Open a version 1 JSON report generated by the RaceRank Lab CLI.");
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
  try {
    const response = await fetch("./reports/" + name + ".json");
    if (!response.ok) throw new Error("Unable to load the benchmark report.");
    const report = checkReport(await response.json());
    if (request === sequence) render(report);
  } catch (error) {
    if (request === sequence) showError(error);
  }
}

$("report").addEventListener("change", () => {
  const name = $("report").value;
  if (name !== "local") loadReport(name);
});
$("open").addEventListener("change", async () => {
  const [file] = $("open").files;
  if (!file) return;
  ++sequence;
  $("error").hidden = true;
  try {
    const report = checkReport(JSON.parse(await file.text()));
    const picker = $("report");
    picker.querySelector('[value="local"]')?.remove();
    picker.append(opt("local", report.dataset.label || "Local report"));
    picker.value = "local";
    render(report);
  } catch (error) {
    showError(error);
  } finally {
    $("open").value = "";
  }
});
$("sample").addEventListener("click", () => {
  $("report").value = "sample";
  loadReport("sample");
});
$("racer").addEventListener("change", listRaces);
$("race").addEventListener("change", renderRace);
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("command").textContent);
    $("copied").textContent = "Command copied.";
  } catch {
    $("copied").textContent = "Select the command to copy it.";
  }
});
new ResizeObserver(() => { if (current) drawCalibration(current); }).observe($("calibration"));
loadReport($("report").value);

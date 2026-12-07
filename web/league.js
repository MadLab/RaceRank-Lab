import {columns, convertCsv, parseCsv} from "../lib/csv-results.js";
import {parseDataset} from "../lib/race-data.js";

const $ = id => document.getElementById(id);
const revision = new URL(import.meta.url).search;
const count = new Intl.NumberFormat("en");

export function initLeague(onReport, onKickScore) {
  const form = $("league-form");
  const cancel = $("cancel-league");
  const status = $("league-status");
  const error = $("league-error");
  const mappingFields = $("mapping-fields");
  const kickscoreControls = $("kickscore-controls");
  const runKickScore = $("run-kickscore");
  const cancelKickScore = $("cancel-kickscore");
  const kickscoreStatus = $("kickscore-status");
  let source, label, csv, worker, timer, loadId = 0;
  let comparison, kickscoreWorker;

  function showError(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  function stop() {
    clearTimeout(timer);
    timer = undefined;
    worker?.terminate();
    worker = undefined;
    cancel.hidden = true;
  }

  function stopKickScore() {
    kickscoreWorker?.terminate();
    kickscoreWorker = undefined;
    runKickScore.disabled = false;
    cancelKickScore.hidden = true;
  }

  function resetKickScore() {
    stopKickScore();
    comparison = undefined;
    kickscoreControls.hidden = true;
    runKickScore.hidden = false;
    kickscoreStatus.textContent = "";
  }

  function startLoad() {
    const id = ++loadId;
    source = undefined;
    csv = undefined;
    stop();
    resetKickScore();
    form.hidden = true;
    $("input-preview").textContent = "";
    $("csv-mapping").hidden = true;
    showError("");
    status.textContent = "Reading results…";
    return id;
  }

  function prepare() {
    try {
      let skipped = 0;
      if (csv) {
        const mapping = Object.fromEntries(new FormData(form).entries());
        ({source, skipped} = convertCsv(csv, mapping));
      }
      const {races} = parseDataset(source);
      const days = new Set(races.map(race => race.day)).size;
      const counted = `${count.format(races.length)} races across ${count.format(days)} race days`;
      const ignored = skipped ? ` · ${count.format(skipped)} rows without a numbered finish skipped` : "";
      $("input-preview").textContent = `${label} · ${counted}${ignored}`;
      showError("");
    } catch (failure) {
      source = undefined;
      $("input-preview").textContent = "";
      showError(failure.message);
    }
    status.textContent = "";
    if (source) {
      status.textContent = "Preparing the comparison…";
      cancel.hidden = false;
      timer = setTimeout(runComparison, 300);
    }
  }

  function showMapping() {
    mappingFields.replaceChildren(...columns.map(({id, label, required}) => {
      const field = document.createElement("label");
      const title = document.createElement("span");
      title.id = `mapping-label-${id}`;
      title.textContent = required ? label : `${label} (optional)`;
      const select = document.createElement("select");
      select.name = id;
      select.setAttribute("aria-labelledby", title.id);
      select.add(new Option(required ? "Choose column" : "None", "-1"));
      csv.headers.forEach((header, i) => select.add(new Option(header, i)));
      select.value = String(csv.mapping[id]);
      field.append(title, select);
      return field;
    }));
    $("csv-mapping").hidden = false;
  }

  $("league-input").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    const id = startLoad();
    try {
      const content = await file.text();
      if (id !== loadId) return;
      label = file.name;
      if (/\.json$/i.test(file.name) || /^\s*\{/.test(content)) source = JSON.parse(content);
      else {
        csv = parseCsv(content);
        showMapping();
      }
      form.hidden = false;
      prepare();
    } catch (failure) {
      if (id !== loadId) return;
      status.textContent = "";
      showError(failure.message);
    }
  });

  mappingFields.addEventListener("change", () => {
    stop();
    resetKickScore();
    prepare();
  });

  form.addEventListener("submit", event => event.preventDefault());
  function runComparison() {
    timer = undefined;
    if (!source || worker) return;
    showError("");
    try {
      worker = new Worker(new URL(`./league-worker.js${revision}`, import.meta.url), {type: "module"});
      cancel.hidden = false;
      status.textContent = "Running the comparison…";
      worker.addEventListener("message", ({data}) => {
        if (data.type === "progress") {
          status.textContent = `Scored ${data.model}. Comparing the remaining models…`;
          return;
        }
        stop();
        status.textContent = data.type === "result" ? "Comparison complete." : "";
        if (data.type === "result") {
          comparison = data.report;
          kickscoreControls.hidden = false;
          onReport(comparison);
        } else showError(data.message);
      });
      worker.addEventListener("error", () => {
        stop();
        status.textContent = "";
        showError("The comparison could not finish in this browser. Try a smaller date range.");
      });
      worker.postMessage({source, label});
    } catch (failure) {
      stop();
      status.textContent = "";
      showError(failure.message);
    }
  }

  cancel.addEventListener("click", () => {
    stop();
    status.textContent = "Comparison cancelled.";
  });

  runKickScore.addEventListener("click", () => {
    if (!comparison || kickscoreWorker) return;
    const {evaluateFrom} = comparison.protocol;
    const {races, pairs} = comparison.models[0].evaluation;
    const reportFailure = message => {
      const wasFocused = document.activeElement === cancelKickScore;
      stopKickScore();
      kickscoreStatus.textContent = message;
      if (wasFocused) runKickScore.focus({preventScroll: true});
    };
    try {
      const active = new Worker(new URL(`./kickscore-worker.js${revision}`, import.meta.url), {type: "module"});
      kickscoreWorker = active;
      runKickScore.disabled = true;
      cancelKickScore.hidden = false;
      cancelKickScore.focus({preventScroll: true});
      kickscoreStatus.textContent = "Running KickScore…";
      active.addEventListener("message", ({data}) => {
        if (kickscoreWorker !== active) return;
        if (data.type === "progress") {
          kickscoreStatus.textContent = `KickScore scored ${count.format(data.scored)} of ${count.format(data.total)} races.`;
        } else if (data.type === "result") {
          const {fits, nonconverged} = data.model.fit;
          const wasFocused = document.activeElement === cancelKickScore;
          stopKickScore();
          runKickScore.hidden = true;
          kickscoreStatus.textContent = nonconverged
            ? `KickScore complete. ${count.format(nonconverged)} of ${count.format(fits)} fits reached the iteration limit.`
            : "KickScore complete.";
          if (wasFocused) kickscoreStatus.focus({preventScroll: true});
          onKickScore(data.model);
        } else reportFailure(data.message);
      });
      active.addEventListener("error", () => {
        if (kickscoreWorker === active) reportFailure("KickScore could not finish in this browser. Try a smaller date range.");
      });
      active.postMessage({source, evaluateFrom, expected: {races, pairs}});
    } catch (failure) {
      reportFailure(failure.message);
    }
  });

  cancelKickScore.addEventListener("click", () => {
    stopKickScore();
    kickscoreStatus.textContent = "KickScore cancelled.";
    runKickScore.focus({preventScroll: true});
  });

  return () => {
    loadId++;
    if (worker || timer) status.textContent = "Comparison cancelled.";
    else status.textContent = "";
    stop();
    resetKickScore();
  };
}

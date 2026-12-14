import {rankSeason} from "../lib/rank-season.js";
import {openCollection} from "../lib/orr.js";
import {parseDataset} from "../lib/race-data.js";

const $ = id => document.getElementById(id);
const revision = new URL(import.meta.url).search;
const count = new Intl.NumberFormat("en");

export function initLeague(onReport, onKickScore) {
  const form = $("league-form");
  const cancel = $("cancel-league");
  const status = $("league-status");
  const error = $("league-error");
  const kickscoreControls = $("kickscore-controls");
  const runKickScore = $("run-kickscore");
  const cancelKickScore = $("cancel-kickscore");
  const kickscoreStatus = $("kickscore-status");
  let source, label, worker, timer, loadId = 0;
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
    stop();
    resetKickScore();
    form.hidden = true;
    $("rank-season").hidden = true;
    $("input-preview").textContent = "";
    showError("");
    status.textContent = "Reading results…";
    return id;
  }

  $("rank-season").addEventListener("click", () => {
    try {
      const json = JSON.stringify(rankSeason(source), null, 2) + "\n";
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([json], {type:"application/json"}));
      link.download = "ranked.season.orr.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (failure) { showError(failure.message); }
  });

  function prepare() {
    try {
      const {races} = parseDataset(source, {minimumDays: 1});
      const days = new Set(races.map(race => race.day)).size;
      const counted = `${count.format(races.length)} races across ${count.format(days)} race days`;
      $("input-preview").textContent = `${label} · ${counted}`;
      showError("");
      $("rank-season").hidden = false;
      if (days < 5) {
        status.textContent = "Rankings available. Model comparisons need at least five race days.";
        return;
      }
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

  const panel = $("converter");
  const toggle = $("csv-toggle");
  function showConverter(visible) {
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.textContent = visible ? "Close CSV importer" : "Import CSV";
    panel.hidden = !visible;
  }

  toggle.addEventListener("click", async () => {
    if (!panel.hidden) return showConverter(false);
    toggle.disabled = true;
    try {
      await import(new URL(`./csv-to-orr.js${revision}`, import.meta.url).href);
      showError("");
      showConverter(true);
    } catch {
      showError("Could not load the CSV importer. Try again or open an ORR season.");
    } finally {
      toggle.disabled = false;
    }
  });

  panel.addEventListener("orr-ready", event => loadFiles([event.detail.file]));

  $("league-input").addEventListener("change", event => {
    const files = Array.from(event.target.files);
    if (!files.length) return;
    event.target.value = "";
    showConverter(false);
    loadFiles(files);
  });

  $("try-kart").addEventListener("click", () => {
    showConverter(false);
    loadFiles([{
      name: "kart-league.orr.zip",
      async arrayBuffer() {
        const response = await fetch($("kart-archive").href);
        if (!response.ok) throw new Error("Could not load the kart season.");
        return response.arrayBuffer();
      },
    }]);
  });

  async function loadFiles(files) {
    const id = startLoad();
    try {
      const inputs = await Promise.all(files.map(async file => ({
        name: file.name, bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      const collection = await openCollection(inputs);
      if (id !== loadId) return;
      source = collection;
      label = String(source.season.series?.name ?? files[0].name);
      form.hidden = false;
      prepare();
      if (source) {
        showConverter(false);
        $("rank-season").focus({preventScroll:true});
      }
    } catch (failure) {
      if (id !== loadId) return;
      status.textContent = "";
      showError(failure.message);
    }
  }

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

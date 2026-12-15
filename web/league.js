import {rankSeason} from "../lib/rank-season.js";
import {openCollection,selectInputs} from "../lib/orr.js";
import {parseDataset} from "../lib/race-data.js";

const $ = id => document.getElementById(id);
const revision = new URL(import.meta.url).search;
const count = new Intl.NumberFormat("en");

export function initLeague(onReport, onKickScore, clearReport) {
  const form = $("league-form");
  const details = $("forecast-details");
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
    details.checked = false;
    clearReport();
    $("revision-controls").replaceChildren();
    $("revision-controls").hidden = true;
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
      const {races, counts} = parseDataset(source, {minimumDays: 1});
      const days = new Set(races.map(race => race.day)).size;
      const pairs = races.reduce((sum, r) => sum + r.field.length * (r.field.length - 1) / 2, 0);
      $("forecast-option").hidden = days < 5 || pairs >= 160_000;
      if ($("forecast-option").hidden) details.checked = false;
      const counted = `${count.format(races.length)} races across ${count.format(days)} race days`;
      const gaps = counts.missingRaces;
      const partial = counts.incomplete;
      const skipped = partial ? ` · ${count.format(partial)} incomplete ${partial === 1 ? "order" : "orders"} skipped` : "";
      const omitted = gaps ? ` · ${count.format(gaps)} missing ${gaps === 1 ? "race" : "races"} skipped` : "";
      $("input-preview").textContent = `${label} · ${counted}${omitted}${skipped}`;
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

  async function chooseInputs(collection,fileName) {
    if (!collection.histories?.length) return collection;
    const panel=$("revision-controls");
    panel.hidden=false;
    const controls=collection.histories.map(({kind,id,history})=>{
      const label=document.createElement("label");
      label.textContent=(kind==="season" ? "Season " : "Race ")+id+" ";
      const menu=document.createElement("select");
      history.revisions.forEach((r,i)=>menu.add(new Option((i+1)+" · "+r.at+" · "+r.reason,r.id)));
      menu.add(new Option("Original record",history.base),0);
      menu.selectedIndex=menu.length-1;
      label.append(menu);
      panel.append(label);
      return {kind,id,menu};
    });
    const pins=()=>controls.map(({kind,id,menu})=>({kind,id,revision:menu.value}));
    const save=document.createElement("button");
    save.type="button";
    save.textContent="Download revision selection";
    save.onclick=()=>{
      const a=document.createElement("a");
      a.href=URL.createObjectURL(new Blob([JSON.stringify(pins(),null,2)],{type:"application/json"}));
      a.download="revisions.json";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    };
    panel.append(save);
    for (const {menu} of controls) menu.onchange=async()=>{
      const request=++loadId;
      stop();
      resetKickScore();
      source=undefined;
      details.checked = false;
      clearReport();
      form.hidden=true;
      status.textContent="Checking revision…";
      try {
        const selected=await selectInputs(collection,pins());
        if (request!==loadId) return;
        source=selected;
        label=(source.season.calendar ?? source.season.series)?.name ?? fileName;
        form.hidden=false;
        prepare();
      } catch (failure) {
        if (request===loadId) { status.textContent=""; showError(failure.message); }
      }
    };
    return selectInputs(collection,pins());
  }

  async function loadFiles(files) {
    const id = startLoad();
    try {
      const inputs = await Promise.all(files.map(async file => ({
        name: file.name, bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      const collection = await openCollection(inputs);
      if (id !== loadId) return;
      const selected = await chooseInputs(collection,files[0].name);
      if (id!==loadId) return;
      source=selected;
      label = String((source.season.calendar ?? source.season.series)?.name ?? files[0].name);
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
  details.addEventListener("change", () => {
    stop();
    resetKickScore();
    clearReport();
    runComparison();
  });
  function runComparison() {
    timer = undefined;
    if (!source || worker) return;
    showError("");
    try {
      const active = new Worker(new URL(`./league-worker.js${revision}`, import.meta.url), {type: "module"});
      worker = active;
      cancel.hidden = false;
      status.textContent = "Running the comparison…";
      worker.addEventListener("message", ({data}) => {
        if (worker !== active) return;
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
        if (worker !== active) return;
        stop();
        status.textContent = "";
        showError("The comparison could not finish in this browser. Try a smaller date range.");
      });
      worker.postMessage({source, label, details: details.checked});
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
    details.checked = false;
    if (comparison) clearReport();
    if (worker || timer) status.textContent = "Comparison cancelled.";
    else status.textContent = "";
    stop();
    resetKickScore();
  };
}

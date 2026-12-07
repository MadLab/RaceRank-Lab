import {columns, convertCsv, parseCsv} from "../lib/csv-results.js";
import {parseDataset} from "../lib/race-data.js";

const $ = id => document.getElementById(id);
const revision = new URL(import.meta.url).search;
const count = new Intl.NumberFormat("en");

export function initLeague(onReport) {
  const form = $("league-form");
  const cancel = $("cancel-league");
  const status = $("league-status");
  const error = $("league-error");
  const mappingFields = $("mapping-fields");
  let source, label, csv, worker, timer, loadId = 0;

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

  function startLoad() {
    const id = ++loadId;
    source = undefined;
    csv = undefined;
    stop();
    form.hidden = true;
    $("input-preview").textContent = "";
    $("csv-mapping").hidden = true;
    $("download-report").hidden = true;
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
    prepare();
  });

  form.addEventListener("submit", event => event.preventDefault());
  function runComparison() {
    timer = undefined;
    if (!source || worker) return;
    showError("");
    try {
      worker = new Worker(new URL(`./league-worker.js${revision}`, import.meta.url), {type: "module"});
      $("download-report").hidden = true;
      cancel.hidden = false;
      status.textContent = "Running the comparison…";
      worker.addEventListener("message", ({data}) => {
        if (data.type === "progress") {
          status.textContent = `Scored ${data.model}. Comparing the remaining models…`;
          return;
        }
        stop();
        status.textContent = data.type === "result" ? "Comparison complete." : "";
        if (data.type === "result") onReport(data.report);
        else showError(data.message);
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

  return () => {
    loadId++;
    if (worker || timer) status.textContent = "Comparison cancelled.";
    else status.textContent = "";
    stop();
  };
}

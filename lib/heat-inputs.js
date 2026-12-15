// These are selected training orders, never inferred from raw results or laps.
const kinds = new Set(["practice", "qualifying", "heat-round", "bracket-round", "main", "final", "race", "stage"]);
const identifier = value => typeof value === "string" && value.trim().length > 0;
const weight = value => Number.isFinite(value) && value >= 0;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export function hasHeatInputs(table) {
  return table && (Object.hasOwn(table, "x-ore-heats") || Object.hasOwn(table, "x-ore-heat-mode") ||
    Object.hasOwn(table, "x-ore-finish-weight"));
}

export function heatInputs(table, runners) {
  const {"x-ore-heats": inputs = [], "x-ore-heat-mode": heatMode = "add",
    "x-ore-finish-weight": finishWeight = 1} = table;
  if (runners.size < 2 || !Array.isArray(inputs) || !["add", "replace"].includes(heatMode) || !weight(finishWeight)) {
    throw Error("Expected a complete primary order, heat list, mode and nonnegative finish weight.");
  }
  const seen = new Set();
  const heats = [];
  for (const item of inputs) {
    if (!item || !identifier(item.session) || !identifier(item.heat) || !kinds.has(item.kind) ||
        !weight(item.weight) || !Array.isArray(item.order) || item.order.length < 2 ||
        Object.keys(item).some(key => !["session", "heat", "kind", "weight", "order"].includes(key))) {
      throw Error("Invalid selected heat.");
    }
    const {session, heat, kind} = item;
    const key = JSON.stringify([session, heat]);
    if (seen.has(key)) throw Error("Duplicate selected heat in one field.");
    seen.add(key);
    const refs = new Set(), order = [];
    for (const pair of item.order) {
      if (!Array.isArray(pair) || pair.length !== 2 || !runners.has(pair[0]) || refs.has(pair[0]) ||
          !Number.isSafeInteger(pair[1]) || pair[1] < 1) {
        throw Error("A heat requires distinct placed refs from its primary order and positive integer places.");
      }
      refs.add(pair[0]);
      order.push([pair[0], pair[1]]);
    }
    order.sort(([a, i], [b, j]) => i - j || compare(a, b));
    heats.push({session, heat, kind, weight: item.weight, order});
  }
  heats.sort((a, b) => compare(a.session, b.session) || compare(a.heat, b.heat));
  return {heats, heatMode, finishWeight};
}

export function requiresHeatSupport(race) {
  return race.heats?.length > 0 || (race.finishWeight ?? 1) !== 1;
}

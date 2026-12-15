import {parseDataset} from "./race-data.js";

export function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export function studyInputs(source, {
  ratedOnly = false, includeQualifying = false, includeSpeed = false, pools = {},
  selected = false, practiceEvents,
} = {}, minimumDays = 1, secondaryTarget) {
  if (![ratedOnly, includeQualifying, includeSpeed].every(flag => typeof flag === "boolean")) {
    throw Error("Use boolean flags for ratedOnly, includeQualifying and includeSpeed.");
  }
  if (includeSpeed && includeQualifying) throw Error("Select speed or qualifying as secondary evidence.");
  const {races, counts} = parseDataset(source, {
    ratedOnly, includeQualifying, includeSpeed, minimumDays, selected, practiceEvents, secondaryTarget,
  });
  if (!pools || Object.getPrototypeOf(pools) !== Object.prototype ||
      Object.entries(pools).some(([key,value]) => !key.trim() || typeof value !== "string" || !value.trim())) {
    throw Error("Map each source class to a named rating pool.");
  }
  for (const race of races) {
    race.sourceClass = race.pool;
    if (Object.hasOwn(pools, race.pool)) race.pool = pools[race.pool];
  }
  return {races:freeze(races), counts};
}

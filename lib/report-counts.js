// Keep coverage comparable across saved studies without copying source metadata.
export function reportCounts(counts) {
  const summary = {};
  for (const key of ["events", "fields", "usable", "withoutResults", "missingRaces", "incomplete"]) {
    const value = counts?.[key];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid count for " + key);
    summary[key] = value;
  }
  return summary;
}

// The benchmark uses Monday as the start of each calendar week.
export function week(date) {
  const days = Date.parse(date + "T00:00:00Z") / 86400000;
  return Math.floor((days + 3) / 7);
}

// The prediction boundary follows each competition calendar. RC uses the
// final fifth of observed dates because its calendar has an offset origin.
export const exampleWindows = {
  rc: {fraction:0.8,relativeDates:true},
  fpv: {evaluation:"2024-09-01"},
  f1: {evaluation:"2023-01-01"},
  skating: {evaluation:"2024-07-01"},
  rowing: {evaluation:"2015-01-01"},
  climbing: {evaluation:"2023-01-01"},
  cubing: {evaluation:"2023-01-01"},
  sprinting: {evaluation:"2025-01-01"},
  swimming: {evaluation:"2021-01-01"},
  chess: {evaluation:"2026-09-01",chess:true},
};
export function exampleWindow(sport, rows) {
  if (!Object.hasOwn(exampleWindows,sport)) throw Error("Unknown benchmark sport.");
  const plan = exampleWindows[sport];
  if (!plan.fraction) return {...plan};
  const days = [...new Set(rows.map(r => r.date))];
  return {evaluation:days[Math.floor(days.length * plan.fraction)],relativeDates:true};
}

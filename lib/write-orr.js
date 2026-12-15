import {writeSeason} from "open-race-record";

// Source importers supply ordered fields. Keep the original benchmark clock for offset-only archives.
export function buildSeason(events, name, metadata = {}) {
  const series = {id: encodeURIComponent(name), name};
  const sport = /f1/.test(name) ? "motor-racing" : /rowing/.test(name) ? "rowing" :
    /swimming/.test(name) ? "swimming" : /chess/.test(name) ? "chess" :
    name === "sprinting" ? "athletics" : "competition";
  const season = {orr: "0.6", kind: "season", calendar: series, season: {id: "study"}, rounds: [], ...metadata};
  const races = events.map(({day, fields, practice, rating_eligible}, index) => {
    const id = "r" + (index + 1);
    const date = new Date(Date.UTC(2000, 0, 3) + day * 864e5).toISOString().slice(0, 10);
    season.rounds.push({id, event: id, status: "run", date});
    const participants = [], people = new Map(), classifications = [], classes = new Map();
    function entry({racer_id, place, main_id, outcome, side}) {
      if (!people.has(racer_id)) {
        const participant = "p" + (people.size + 1);
        people.set(racer_id, participant);
        participants.push({id: participant, ref: "lab:" + racer_id});
      }
      return {participant: people.get(racer_id), position: place, status: outcome === "dsq" ? "dq" : outcome,
        "x-lab-main": main_id, "x-lab-side": side};
    }
    for (const field of fields) {
      const pool = encodeURIComponent(field.pool_id);
      classes.set(pool, {id: pool, name: field.pool_id});
      for (const kind of ["finish", "qualifying"]) {
        if (!field[kind]?.length) continue;
        classifications.push({id: kind + "-" + (classifications.length + 1), kind, published: false,
          class: pool, field: field.field_id, "x-lab-rated": field.rating_eligible,
          entries: field[kind].map(entry)});
      }
    }
    return {orr: "0.6", kind: "race", event: {id, date, name: name + " " + id, sport},
      participants, classes: [...classes.values()], classifications, "x-lab-practice": practice, "x-lab-rated": rating_eligible};
  });
  return {season, races};
}

export function packSeason({season, races, missingRaces}) {
  return writeSeason({season, races, ...(missingRaces && {missingRaces})}, {collectionId: (season.calendar ?? season.series).id + "-" + season.season.id});
}

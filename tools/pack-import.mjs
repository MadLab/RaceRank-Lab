// Share the same ORR writer with the Python source importers.
import {readFileSync} from "node:fs";
import {buildSeason, packSeason} from "../lib/write-orr.js";

const {name, events, provenance} = JSON.parse(readFileSync(0, "utf8"));
process.stdout.write(await packSeason(buildSeason(events, name, {"x-lab-source": provenance})));

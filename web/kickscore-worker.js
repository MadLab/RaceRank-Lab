import {compareKickScore} from "../lib/kickscore.js";
import {parseDataset} from "../lib/race-data.js";

self.addEventListener("message", ({data: {source, evaluateFrom, expected}}) => {
  try {
    const model = compareKickScore(parseDataset(source), evaluateFrom, expected, (scored, total) => {
      self.postMessage({type: "progress", scored, total});
    });
    self.postMessage({type: "result", model});
  } catch (error) {
    self.postMessage({type: "error", message: error.message});
  }
});

# Reproducible studies

A study asks one question about a fixed ORR season. Run these from the project root with Node 22.12 or newer and the locked dependencies installed.

```sh
npm run study -- studies/qualifying.json data/sample.orr.zip --output result.json
npm run study -- --replay result.json data/sample.orr.zip
npm run study -- studies/reference.json data/examples/kart-league.orr.zip
```

The first command creates a private file and refuses to overwrite an existing one. Replay uses the saved recipe and revision choices, checks the SHA-256 of the selected inputs and compares the complete report including model versions. Keep the source files, dependency lock, and Lab commit with your study. A report alone cannot restore missing data or old software. For a separate experiment use `--expect-sha256 HASH` to require the same inputs. With a history-capable ORR package, `--revisions pins.json` accepts the viewer's selection array of `{kind,id,revision}` objects. Reports omit revision logs but can include identifiers and settings. Review before sharing.

## Design a comparison

Copy a recipe and give it a new ID and question. Name the baseline and at least one alternative. All cases see the same dates and outcomes.

- [reference.json](reference.json) runs the 16 original rule settings against the final quarter of classified dates. The report lists each setting.
- [qualifying.json](qualifying.json) uses dates from the sample. Earlier dates train the models. From validationFrom onward the models predict finishes before observing that day's results. The lowest validation log loss selects a case, breaking ties by recipe order. Only later dates, starting at testFrom, measure its performance. All cases continue learning after each test date.
- [speed-weight.json](speed-weight.json) requires ORR speed orders. A speed-only event can train the model but never counts as a finish. With zero weight it does not advance the model clock. Resolve conflicting boards before running a study.

Choose testFrom or testFraction. Set validationFrom to the first race date to use all earlier races for selection. A later validationFrom lets the models build history before comparing settings. Without validationFrom the runner compares cases without selecting one. Change practiceWeight, fieldExponent, training (class-wide or each-main), rating, predict, displayed probabilities, or one of qualifyingWeight and speedWeight. Use ratedOnly to honor explicit exclusions. See [settings and runner](../lib/studies.js) for accepted names.

Each race gets equal weight. Log loss and Brier score favor lower values. Accuracy favors higher values. Differences subtract the baseline. Intervals resample blocks of consecutive race dates in pairs with a fixed seed. Each test window needs at least two nonempty blocks for an interval. A smaller sample reports a point estimate with a null interval. Keep the final test period separate from recipe design.

An evaluation window needs at least one untied pair. A weighted speed or qualifying order needs a later scored finish in the same pool. An order that appears for the first time on the last date cannot inform a prediction. Use [interpretation studies](interpretations.md) to test different sets of prior results against the same finishes.

To check how quickly the leaderboard moves, whether newcomers stay near the top and how much recent evidence supports the leaders, use the [ranking quality study](interpretations.md#ranking-quality) alongside the forecast comparison.

## Reuse the library

```js
import {readDataset} from "./lib/dataset.js";
import {inputOptions, runStudy} from "./lib/studies.js";

const data = await readDataset(files, inputOptions(recipe));
const report = runStudy(data, recipe);
```

For a private model pass `{adapters: new Map([[modelName, {version, create}]])}` as the third argument. Each factory supplies snapshot and observe methods like [rankingVariant](../lib/rule-study.js). Load implementations from trusted application code. Recipes cannot load scripts. The CLI handles built-in models only.

This measures predictions. A rule about who qualifies for a championship or how an appeal should change the official standings needs separate policy tests. A site's dataset, exceptions and adoption decisions can stay in its own repository.

---

**Related projects** · [RaceRank](https://github.com/MadLab/RaceRank) · [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html)

[RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) was created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).

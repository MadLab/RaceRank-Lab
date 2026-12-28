"""Run after npm run build with Python Playwright and Chromium installed."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from zipfile import ZipFile
import json
import shutil

from playwright.sync_api import expect, sync_playwright

def records(path):
    """Check each manifest digest and compare JSON independently of key order."""
    with ZipFile(path) as bundle:
        manifest = json.loads(bundle.read("collection.orr.json"))
        assert sorted(bundle.namelist()) == sorted(["collection.orr.json"] + [row["path"] for row in manifest["files"]])
        for row in manifest["files"]:
            data = bundle.read(row["path"])
            assert row.pop("sha256") == sha256(data).hexdigest()
            row["record"] = json.loads(data)
            # The bundled season keeps ORR 0.6. The converter writes the current version.
            row["record"].pop("orr")
        manifest.pop("orr")
        return manifest

site = Path(__file__).resolve().parents[1] / "_site"
handler = partial(SimpleHTTPRequestHandler, directory=str(site))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as driver:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    scores = page.locator(".score-chart tbody")
    proprietary_rows = scores.locator("th", has_text="RaceRank Pro")
    timeline = page.locator("#benchmark-timeline")
    page.click("#csv-toggle")
    page.click("#sample")
    page.wait_for_selector("text=16 races · ORR 0.7 validated")
    with page.expect_download() as archive:
        page.click("#export")
    assert records(archive.value.path()) == records(site / "kart-league.orr.zip")
    page.click("#use")
    page.wait_for_selector("text=Comparison complete.")
    expect(timeline).to_be_hidden()
    assert not page.is_visible("#explorer")
    page.check("#forecast-details")
    page.wait_for_selector("#explorer")
    assert page.locator("#race-table tbody tr").count() > 0

    def no_forecasts():
        assert not page.is_visible("#explorer")
        assert page.locator("#explorer select option, #explorer tbody tr").count() == 0

    page.uncheck("#forecast-details")
    no_forecasts()
    page.wait_for_selector("text=Comparison complete.")
    no_forecasts()
    page.check("#forecast-details")
    page.wait_for_selector("#explorer")

    def ranking():
        with page.expect_download() as ranked:
            page.click("#rank-season")
        return json.loads(ranked.value.path().read_bytes())

    result = ranking()
    assert result["calendar"]["name"] == "Fictional Kart League"
    assert result["ratings"][0]["system"] == "RaceRank"
    page.click("#csv-toggle")
    page.set_input_files("#files", {
        "name": "round.csv", "mimeType": "text/csv",
        "buffer": b"Date,Member,Place\n2026-01-01,1,1\n2026-01-01,2,2",
    })
    page.wait_for_selector("text=1 race · ORR 0.7 validated")
    page.click("#use")
    page.wait_for_selector("text=needs a stable ORR ref")
    no_forecasts()
    assert not page.is_checked("#forecast-details")
    assert not page.is_visible("#dashboard")
    page.select_option("select[name=ref]", label="Member")
    page.click("#use")
    page.wait_for_selector("text=Rankings available.")
    assert len(ranking()["rounds"]) == 1
    page.set_input_files("#league-input", archive.value.path())
    page.wait_for_selector("text=Fictional Kart League · 16 races across 16 race days")
    assert ranking() == result
    page.wait_for_selector("text=Comparison complete.")
    assert proprietary_rows.count() == 0
    assert not page.is_visible("#racerank-pro")
    expect(timeline).to_be_hidden()
    page.reload()
    page.click("#try-kart")
    page.wait_for_selector("text=Comparison complete.")
    assert not page.is_checked("#forecast-details")
    assert not page.is_visible("#explorer")
    bundled = ranking()
    assert bundled.pop("orr") == "0.6"
    assert bundled == {key: value for key, value in result.items() if key != "orr"}
    assert proprietary_rows.count() == 0
    assert not page.is_visible("#racerank-pro")
    glicko_accuracy = scores.locator('[data-model="standard-glicko2"] .accuracy-reading strong')
    assert glicko_accuracy.inner_text() == "80.00%"
    page.check("#forecast-details")
    page.wait_for_selector("#explorer")
    page.click('label:has(input[value="f1"])')
    page.wait_for_selector("#result-title")
    assert page.is_checked('input[value="f1"]')
    assert not page.is_checked("#forecast-details")
    no_forecasts()

    reports = json.loads((site / "reports" / "examples.json").read_text())
    examples = page.locator('input[name="dataset"]')
    assert examples.count() == 10
    assert examples.nth(1).get_attribute("value") == "fpv"
    for example in examples.all():
        sport = example.get_attribute("value")
        report = reports[sport]
        split = report["protocol"]["timeline"]
        page.locator(f'label:has(input[name="dataset"][value="{sport}"])').click()
        page.wait_for_selector('#dashboard[aria-busy="false"]')
        expect(page.locator("#result-title")).to_have_text(report["dataset"]["label"])
        assert not page.is_visible("#error"), sport
        range_controls = page.locator("#calibration-scale")
        groups = sum(1 for model in report["models"] for b in model["evaluation"]["calibration"] if b["pairs"])
        calibration_rows = page.locator("#calibration-table tbody tr")
        expect(calibration_rows).to_have_count(groups)
        if sport == "chess":
            expect(range_controls).to_be_visible()
            zoomed = range_controls.locator('[data-range="zoomed"]')
            full = range_controls.locator('[data-range="full"]')
            expect(zoomed).to_have_attribute("aria-pressed", "true")
            legend = page.locator("#calibration-legend button")
            expect(legend).to_have_count(len(report["models"]) - 2)
            chart = page.locator("#calibration")
            image = chart.evaluate("el => el.toDataURL()")
            full.click()
            expect(full).to_have_attribute("aria-pressed", "true")
            expect(zoomed).to_have_attribute("aria-pressed", "false")
            expect(legend).to_have_count(len(report["models"]))
            expect(calibration_rows).to_have_count(groups)
            assert chart.evaluate("el => el.toDataURL()") != image
            zoomed.click()
            expect(zoomed).to_have_attribute("aria-pressed", "true")
            expect(full).to_have_attribute("aria-pressed", "false")
            expect(calibration_rows).to_have_count(groups)
            assert chart.evaluate("el => el.toDataURL()") == image
        else:
            expect(range_controls).to_be_hidden()
        assert proprietary_rows.count() == 1, sport
        pro_link = scores.locator('[data-model="racerank-pro"] th a')
        expect(pro_link).to_have_text("RaceRank Pro")
        expect(pro_link).to_have_attribute("href", "https://racerank.ing/")
        pro_note = page.locator("#racerank-pro")
        expect(pro_note).to_be_visible()
        expect(pro_note).to_have_text(
            "Uploads run open-source models only. For proprietary models, we publish results from "
            "supervised runs on the same benchmark data."
        )
        expect(pro_note.locator("a")).to_have_count(0)
        if sport == "fpv":
            expect(page.locator("#comparison-source")).to_be_hidden()
            expect(page.locator("#coverage")).to_contain_text("20 race days")
        expect(timeline).to_be_visible()
        phases = timeline.locator("#timeline-phases > div")
        expect(phases.locator("dt")).to_have_text(["Learn", "Predict"])
        assert phases.count() == 2, sport
        segments = timeline.locator("#timeline-track > span")
        assert segments.count() == 2, sport
        unit = "game" if sport == "chess" else "race"
        for phase, data in zip(phases.all(), split["phases"], strict=True):
            assert phase.get_attribute("data-phase") == data["kind"], sport
            days, results = data["days"], data["results"]
            day_unit = "date" if days == 1 else "dates"
            result_unit = unit if results == 1 else unit + "s"
            details = phase.locator("dd")
            counts = f"{results:,} {result_unit}"
            if days != results:
                counts = f"{days:,} {day_unit} · {counts}"
            assert details.last.inner_text() == counts, sport
            assert details.count() == (1 if sport == "rc" else 2), sport
            if sport != "rc":
                assert details.first.inner_text().strip(), sport
        cutoff = timeline.locator("#timeline-cutoff")
        if sport == "rc":
            learn = next(phase for phase in split["phases"] if phase["kind"] == "learn")
            day = 1 + learn["days"]
            assert cutoff.inner_text() == f"on race day {day:,}"
            assert cutoff.locator("time").count() == 0
        else:
            first_scored_date = next(phase["firstDate"] for phase in split["phases"] if phase["kind"] == "predict")
            date_cutoff = cutoff.locator("time")
            expect(date_cutoff).to_be_visible()
            expect(date_cutoff).to_have_attribute("datetime", first_scored_date)
        days_by_phase = [phase["days"] for phase in split["phases"]]
        for width in (1280, 320):
            page.set_viewport_size({"width": width, "height": 800})
            assert timeline.evaluate("""panel => {
                const bounds = panel.getBoundingClientRect();
                return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth
                    && panel.scrollWidth <= panel.clientWidth
                    && [...panel.querySelectorAll("dd")].every(label => label.scrollWidth <= label.clientWidth);
            }"""), (sport, width)
            bars = [segment.bounding_box() for segment in segments.all()]
            total_width = sum(bar["width"] for bar in bars)
            for bar, days in zip(bars, days_by_phase, strict=True):
                assert abs(bar["width"] - total_width * days / sum(days_by_phase)) < 1, (sport, width)
            if width == 1280:
                for bar, phase in zip(bars, phases.all(), strict=True):
                    label = phase.bounding_box()
                    assert abs(bar["x"] - label["x"]) < 1, sport
                    assert abs(bar["width"] - label["width"]) < 1, sport

    page.set_input_files("#league-input", archive.value.path())
    page.wait_for_selector("text=Comparison complete.")
    expect(page.locator("#calibration-scale")).to_be_hidden()
    expect(timeline).to_be_hidden()
    assert proprietary_rows.count() == 0
    browser.close()
    server.shutdown()

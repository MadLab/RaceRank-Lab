"""Run after npm run build with Python Playwright and Chromium installed."""
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from zipfile import ZipFile
import json
import shutil

from playwright.sync_api import sync_playwright

def records(path):
    """Check each manifest digest and compare JSON independently of key order."""
    with ZipFile(path) as bundle:
        manifest = json.loads(bundle.read("collection.orr.json"))
        assert sorted(bundle.namelist()) == sorted(["collection.orr.json"] + [row["path"] for row in manifest["files"]])
        for row in manifest["files"]:
            data = bundle.read(row["path"])
            assert row.pop("sha256") == sha256(data).hexdigest()
            row["record"] = json.loads(data)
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
    page.click("#csv-toggle")
    page.click("#sample")
    page.wait_for_selector("text=16 races · ORR 0.6 validated")
    with page.expect_download() as archive:
        page.click("#export")
    assert records(archive.value.path()) == records(site / "kart-league.orr.zip")
    page.click("#use")
    page.wait_for_selector("text=Comparison complete.")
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
    page.wait_for_selector("text=1 race · ORR 0.6 validated")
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
    page.reload()
    page.click("#try-kart")
    page.wait_for_selector("text=Comparison complete.")
    assert not page.is_checked("#forecast-details")
    assert not page.is_visible("#explorer")
    assert ranking() == result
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

    examples = page.locator('input[name="dataset"]')
    assert examples.count() == 9
    for example in examples.all():
        sport = example.get_attribute("value")
        page.locator(f'label:has(input[name="dataset"][value="{sport}"])').click()
        page.wait_for_selector('#dashboard[aria-busy="false"]')
        assert not page.is_visible("#error"), sport
        assert proprietary_rows.count() == 1, sport
        assert scores.locator('[data-model="racerank-pro"] th a').inner_text() == "RaceRank Pro", sport
    browser.close()
    server.shutdown()

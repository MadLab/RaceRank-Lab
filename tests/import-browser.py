"""Run after npm run build with Python Playwright and Chromium installed."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import shutil

from playwright.sync_api import sync_playwright

site = Path(__file__).resolve().parents[1] / "_site"
handler = partial(SimpleHTTPRequestHandler, directory=str(site))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as driver:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.click("#csv-toggle")
    page.click("#sample")
    page.wait_for_selector("text=16 races · ORR schema checked")
    with page.expect_download() as archive:
        page.click("#export")
    assert archive.value.path().read_bytes() == (site / "kart-league.orr.zip").read_bytes()
    page.click("#use")
    page.wait_for_selector("text=Comparison complete.")

    def ranking():
        with page.expect_download() as ranked:
            page.click("#rank-season")
        return json.loads(ranked.value.path().read_bytes())

    result = ranking()
    assert result["series"]["name"] == "Fictional Kart League"
    assert result["ratings"][0]["system"] == "RaceRank"
    page.click("#csv-toggle")
    page.set_input_files("#files", {
        "name": "round.csv", "mimeType": "text/csv",
        "buffer": b"Date,Member,Place\n2026-01-01,1,1\n2026-01-01,2,2",
    })
    page.wait_for_selector("text=1 race · ORR schema checked")
    page.click("#use")
    page.wait_for_selector("text=needs a stable ORR ref")
    page.select_option("select[name=ref]", label="Member")
    page.click("#use")
    page.wait_for_selector("text=Rankings available.")
    assert len(ranking()["rounds"]) == 1
    page.set_input_files("#league-input", archive.value.path())
    page.wait_for_selector("text=Fictional Kart League · 16 races across 16 race days")
    assert ranking() == result
    page.reload()
    page.click("#try-kart")
    page.wait_for_selector("text=Comparison complete.")
    assert ranking() == result
    browser.close()
    server.shutdown()

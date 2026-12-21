"""Optional browser regression test. Run from the project root with Playwright."""

import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import expect, sync_playwright


def check(page, url, standalone):
    requests = []
    errors = []
    page.on("request", lambda req: requests.append(req.url))
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on(
        "console", lambda msg: errors.append(msg.text) if msg.type == "error" else None
    )
    page.set_default_timeout(4000)
    page.goto(url)
    rows = page.locator("article")
    expect(rows).to_have_count(5)
    if os.environ.get("UPDATE_SCREENSHOT") and standalone:
        page.screenshot(path="preview.png", full_page=True)
    page.get_by_text("Breaking 4").click()
    expect(rows).to_have_count(4)
    page.fill("#search", "viewer")
    expect(rows).to_have_count(1)
    with page.expect_download() as download:
        page.click("#save")
    assert len(json.loads(download.value.path().read_text())) == 5
    with page.expect_download() as download:
        page.click("#md")
    assert "4 breaking" in download.value.path().read_text()
    page.set_viewport_size({"width": 360, "height": 780})
    assert page.evaluate("document.body.scrollWidth") <= 360
    page.click("#swap")
    expect(page.locator("#oldName")).to_have_text("after.json")
    page.set_input_files("#old", "examples/before.anchor.json")
    expect(page.locator("#save")).to_be_disabled()
    page.set_input_files("#new", "examples/after.json")
    expect(page.locator("#status.error")).to_contain_text("same IDL format")
    page.set_input_files("#new", "examples/after.anchor.json")
    expect(rows).to_have_count(4)
    page.click("#swap")
    expect(page.locator("#oldName")).to_have_text("after.anchor.json")
    expect(page.locator("#newName")).to_have_text("before.anchor.json")
    expect(page.locator("#rows")).to_contain_text("Removed")
    page.set_input_files("#new", "examples/after.anchor.json")
    expect(page.locator("#rows")).to_contain_text("No interface changes detected.")
    page.set_input_files("#new", "diff.js")
    expect(page.locator("#status.error")).to_be_visible()
    expect(page.locator("#save")).to_be_disabled()
    page.click("#reset")
    expect(rows).to_have_count(5)
    assert not errors, errors
    if standalone:
        assert requests == [url], requests


with (
    ThreadingHTTPServer(("127.0.0.1", 0), SimpleHTTPRequestHandler) as server,
    sync_playwright() as pw,
):
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        for filename in ["index.html", "rattle-diff.html"]:
            page = browser.new_page(viewport={"width": 1100, "height": 960})
            check(
                page,
                f"http://127.0.0.1:{server.server_port}/{filename}",
                filename == "rattle-diff.html",
            )
            page.close()
        browser.close()
    finally:
        server.shutdown()
print("Browser checks passed for the source and standalone pages")

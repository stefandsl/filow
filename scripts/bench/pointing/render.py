"""Regenerate the synthetic PNGs from local HTML with an installed Chromium."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
fixtures = here / "fixtures"
cases = []
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as playwright:
    subprocess.run(["node", here / "pages.cjs", tmp], check=True)
    browser = playwright.chromium.launch(executable_path=sys.argv[1])
    for layout in range(15):
        stem = Path(tmp) / str(layout)
        spec = json.loads(stem.with_suffix(".json").read_text())
        selector = spec.pop("selector")
        for scale in [1, 1.5]:
            page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=scale)
            page.goto(stem.with_suffix(".html").as_uri())
            rect = page.locator(selector).bounding_box()
            case_id = f"{len(cases)+1:03d}"
            png = page.screenshot(path=fixtures / (case_id + ".png"))
            w, h = [int.from_bytes(png[n:n+4], "big") for n in (16,20)]
            assert (w, h) == (1280*scale, 720*scale)
            x, y = rect["x"], rect["y"]
            cases.append(dict(id=case_id, **spec, scale=scale, width=w, height=h,
                              rect=[v*scale for v in (x, y, x+rect["width"], y+rect["height"])]))
            page.close()
    browser.close()
(fixtures / "cases.json").write_text(json.dumps(cases, indent=2)+"\n", encoding="utf8")

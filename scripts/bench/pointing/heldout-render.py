"""Render the frozen English pages with local Chromium. No network resources."""
import hashlib
import json
import sys
from html import escape
from pathlib import Path
from playwright.sync_api import sync_playwright

# Title, column or panel name, controls in reading order, marked index.
PAGES = [
    ("table", "Seed inventory", "Variety", "Dill|Fennel|Sorrel|Chives|Basil", 2),
    ("table", "Ferry departures", "Pier", "West quay|Beacon|Shipyard|Mill dock|East bank", 0),
    ("table", "Kiln schedule", "Glaze", "Amber|Chalk|Indigo|Sage|Pearl", 4),
    ("table", "Orchard harvest", "Plot", "Alder|Cedar|Elm|Spruce|Pine", 1),
    ("toolbar", "Photo contact sheet", "Image tools", "Rotate|Mirror|Trim|Tint|Frame", 1),
    ("toolbar", "Audio session", "Track tools", "Split|Loop|Mute|Fade|Mix", 3),
    ("toolbar", "Map studio", "Drawing tools", "Pan|Trace|Measure|Snap|Layer", 2),
    ("menu", "Print workshop", "Sheet actions", "Proof|Collate|Stamp|Fold|Stack", 4),
    ("menu", "Mail sorting", "Message actions", "Flag|Forward|Snooze|Route|Recall", 2),
    ("menu", "Field notebook", "Entry actions", "Pin|File|Link|Seal|Index", 0),
    ("form", "Station roster", "Shift lead", "Badge|Display name|Station|Call sign|Shift", 1),
    ("form", "Workshop booking", "Host details", "Room|Team|Day|Department|Guests", 3),
    ("form", "Broadcast slot", "Schedule details", "Date|Channel|Host|Duration|Time zone", 4),
    ("tabs", "Marine survey", "Survey log", "Cruises|Samples|Depths|Species|Crew", 1),
    ("tabs", "Museum catalogue", "Collections", "Objects|Loans|Donors|Labels|Venues", 3),
    ("tabs", "Robotics lab", "Bench records", "Motors|Sensors|Trials|Parts|Faults", 4),
]
FORM_VALUES = [
    ["B42", "Terry Lim", "Marina", "Reed", "Morning"],
    ["Loft", "Ceramics", "Friday", "Operations East", "Six"],
    ["Tuesday", "Local", "June", "One hour", "UTC +03"],
]


def page_html(index, kind, title, caption, labels, dark):
    controls = []
    for i, label in enumerate(labels):
        tag = f'id="c{i}"'
        if kind == "table":
            controls.append(f'<tr><td {tag}>{label}</td><td>{17+index*8+i*3}</td><td>{42+i*9}</td></tr>')
        elif kind == "form":
            value = escape(FORM_VALUES[index-10][i])
            controls.append(f'<label>{label}<input {tag} value="{value}"></label>')
        else:
            controls.append(f'<button {tag}>{label}</button>')
    body = "".join(controls)
    if kind == "table":
        body = f'<table><tr><th>{caption}</th><th>Booked</th><th>Available</th></tr>{body}</table>'
    bg, fg, panel = ("#273138", "#f0f3ef", "#374348") if dark else ("#f0f3ed", "#202a26", "#fcfcfa")
    return f"""<!doctype html><meta charset="utf-8"><style>
    *{{box-sizing:border-box}} body{{margin:0;font:18px Arial;background:{bg};color:{fg}}}
    header{{background:#30524c;color:white;padding:16px 38px}} aside{{position:absolute;top:100px;
    left:30px;line-height:2.6}} main{{position:absolute;left:{249+(index*37)%201}px;top:{82+(index*29)%117}px}}
    h1{{margin:0 0 16px}} section{{border:1px solid #87988c;background:{panel};padding:16px}}
    h3{{margin:0 0 12px}} button,input{{font:inherit;color:inherit;background:transparent;
    border:1px solid #87988c;padding:8px 15px;margin:2px}} .menu button,label{{display:block}}
    .menu button{{width:205px;text-align:left}} input{{margin-left:14px}} table{{border-collapse:collapse}}
    td,th{{border:1px solid #87988c;padding:9px 26px;text-align:left}}
    </style><header>Field office / Records</header><aside>Overview<br>Directory<br>Calendar<br>Tools</aside>
    <main><h1>{title}</h1><section class="{kind}"><h3>{caption}</h3>{body}</section></main>"""


def render(executable, out):
    cases = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=executable, args=["--disable-background-networking"])
        for index, (kind, title, caption, text, target) in enumerate(PAGES):
            labels = text.split("|")
            dark = index % 2 == (1 if kind == "table" else 0)
            for scale in ([1, 1.5] if kind == "table" else [1]):
                page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=scale)
                page.set_content(page_html(index, kind, title, caption, labels, dark))
                box = page.locator(f"#c{target}").bounding_box()
                x, y, w, h = [box[key] for key in ("x", "y", "width", "height")]
                assert 0 < x < x+w < 1280 and 0 < y < y+h < 720
                case_id = f"h{len(cases)+1:02d}"
                png = page.screenshot(path=out / (case_id + ".png"))
                cases.append(dict(id=case_id, kind=kind, target=labels[target], scale=scale,
                                  width=int(1280*scale), height=int(720*scale),
                                  rect=[v*scale for v in (x, y, x+w, y+h)],
                                  pngSha256=hashlib.sha256(png).hexdigest()))
                page.close()
        browser.close()
    (out / "cases.json").write_text(json.dumps(cases, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    render(sys.argv[1], Path(sys.argv[2]))

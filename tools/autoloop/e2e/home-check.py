from playwright.sync_api import sync_playwright
from pathlib import Path
import time, sys

mode = sys.argv[1]
shots = Path(sys.argv[2])
shots.mkdir(exist_ok=True)
origin = "http://127.0.0.1:5192"


def until(fn, seconds=45):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            r = fn()
            if r:
                return r
        except Exception:
            pass
        time.sleep(0.2)
    raise RuntimeError("timed out: " + str(fn))


with sync_playwright() as pw:
    b = until(
        lambda: pw.chromium.connect_over_cdp("http://127.0.0.1:9391", timeout=1500)
    )
    ctx = b.contexts[0]

    def pagewith(url):
        ctx.cookies()
        return next((p for p in ctx.pages if url in p.url), None)

    if mode == "first":
        w = until(lambda: pagewith("welcome.html"))
        w.locator("#start").click()
        w.locator("#live-practice").uncheck()
        w.locator("#start").click()
        w.locator("#start").click()
        w.locator('[data-step="setup"]:visible').wait_for()
        w.wait_for_function("!document.querySelector('#start').disabled")
        w.locator("#secondary:visible, #start:visible").first.click()
    p = until(lambda: pagewith(origin + "/home"), 70)
    p.set_default_timeout(8000)
    rail = p.locator("[data-home-entry]")
    rail.first.wait_for()
    print("launch", mode, p.url, flush=True)
    if mode == "offline":
        # Select the packaged window's own Offline menu command by label.
        import subprocess
        p.evaluate("localStorage.setItem('prefs:startMode', 'cloud')")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                        str(Path(__file__).with_name("home-offline.ps1")), sys.argv[3]], check=True, timeout=20)
        assert p.evaluate("async () => (await (await fetch('/api/local/status')).json()).offline")
        p.route("**/api/stt/status", lambda r: r.fulfill(json={"openai": True, "elevenlabs": False}))
        p.locator("[data-home-entry=points]").click()
        p.locator(".home-open").click()
        p.locator(".prompter").wait_for()
        p.locator(".backend-choice option[value=whisper]").wait_for(state="attached")
        routes = p.locator(".backend-choice option").evaluate_all("opts=>opts.map(o=>o.value)")
        chip = p.locator(".chip.err").filter(has_text="Offline").count()
        print("Home Offline enabled; prompter speech choices", routes, "Offline chips", chip, flush=True)
        p.locator(".action-start .btn.primary").click()
        p.get_by_role("dialog").locator(".startmode").wait_for()
        assert p.locator(".startmode .mode").first.get_by_role("button").is_disabled()
        print("Remembered Cloud blocked; no outbound consent requested", flush=True)
        assert routes == ["auto", "whisper"] and chip == 1
        assert not p.locator(".okf-notice-send").is_visible()
        p.keyboard.press("Escape")
        # Exercise Auto with a cached-model marker; this checks routing without model inference.
        p.evaluate("""async () => {
          localStorage.setItem('prefs:startMode', 'auto');
          const cache = await caches.open('home-route-test');
          await cache.put('/onnx-community/whisper-base/config.json', new Response('{}'));
        }""")
        with p.expect_response(lambda response: response.url == origin + "/api/local/plan") as planned:
            p.locator(".action-start .btn.primary").click()
        plan = planned.value.json()
        assert plan["offline"] and plan["stt"]["backend"] == "whisper"
        print("Auto selected Whisper with a cached-model fixture", flush=True)
        sys.exit(0)
    if mode == "slideshow":
        (shots.parent / "slideshow" / "start-show").touch()
        target = until(lambda: pagewith("/mirror?compact=1&overlay=1"))
        assert p.url == origin + "/" and "code=" in target.url
        target.locator(".stage").wait_for()
        assert target.locator(".code-input").count() == 0
        print(
            "PowerPoint watcher fixture: slideshow start paired the presenter overlay"
        )
        sys.exit(0)
    if mode == "screen":
        p.keyboard.press("Control+Shift+Space")
        picker = until(lambda: pagewith("picker.html"))
        assert p.url == origin + "/"
        picker.locator("canvas").wait_for()
        assert picker.evaluate(
            "async () => (await window.picker.frame()).dataUrl.startsWith('data:image/jpeg;base64,')"
        )
        picker.mouse.move(32, 32)
        picker.mouse.down()
        picker.mouse.move(84, 84)
        with picker.expect_event("close"):
            picker.mouse.up()
        print("Screen Sense captured a region from the QA window shortcut")
        sys.exit(0)
    if mode == "prepared":
        p.evaluate("window.filow.okFilow.openPanel()")
        panel = until(lambda: pagewith("/okfilow/panel"))
        panel.bring_to_front()
        button = panel.locator(".okf-board-link + button")
        try:
            button.click(timeout=8000)
        except Exception:
            print(panel.locator("body").inner_text()[:4000], flush=True)
            raise
        p.get_by_role("dialog").locator("table").wait_for()
        p.wait_for_timeout(500)
        assert p.get_by_role("dialog").locator("table").is_visible()
        assert p.url == origin + "/"
        print("prepared board opened from Home")
        sys.exit(0)
    if mode == "pair":
        p.evaluate("void window.filow.pointsWindow.set(true)")
        target = until(lambda: pagewith("/mirror?"))
        from urllib.parse import urlparse, parse_qs

        paired_code = bool(parse_qs(urlparse(target.url).query).get("code"))
        print(
            "points opened; pairing code present:",
            paired_code,
            "main:",
            p.url,
            flush=True,
        )
        assert paired_code and p.url == origin + "/"
        target.locator(".overlay-note").wait_for()
        sys.exit(0)
    if mode == "media":
        cdp = ctx.new_cdp_session(p)
        for theme in ["light", "dark"]:
            p.evaluate("theme=>window.filow.updatePreferences({theme})", theme)
            cdp.send(
                "Emulation.setEmulatedMedia",
                {
                    "features": [
                        {"name": "prefers-reduced-transparency", "value": "reduce"},
                        {"name": "prefers-reduced-motion", "value": "reduce"},
                    ]
                },
            )
            assert p.evaluate(
                "matchMedia('(prefers-reduced-transparency: reduce)').matches"
            )
            assert p.locator("article").evaluate(
                "el=>getComputedStyle(el).backgroundColor.startsWith('rgb(')"
            )
            assert rail.first.evaluate(
                "el=>getComputedStyle(el).transitionDuration==='0s'"
            )
        p.emulate_media(forced_colors="active")
        rail.first.focus()
        assert rail.first.evaluate(
            "el=>getComputedStyle(el).outlineStyle==='solid' && matchMedia('(forced-colors: active)').matches"
        )
        print(
            "opaque panels and immediate motion for both themes, forced-color focus visible"
        )
        sys.exit(0)
    if mode == "actionfocus":
        p.locator("[data-home-entry=points]").click()
        p.locator("[data-home-entry=board]").hover()
        p.wait_for_timeout(350)
        p.locator(".home-open").focus()
        p.evaluate("window.savedControl=document.activeElement")
        p.keyboard.press("Escape")
        assert p.locator('a[href="/"]').inner_text()
        assert p.evaluate("document.activeElement===window.savedControl"), (
            "Escape removed the focused action"
        )
        p.keyboard.press("Enter")
        p.locator(".prompter").wait_for()
        p.locator('a[href="/home"]').click()
        p.locator("[data-home-entry=board]").click()
        p.keyboard.press("Tab")
        p.keyboard.press("Space")
        until(lambda: pagewith("/okfilow/whiteboard"))
        print(
            "Escape on focused command restored link; Enter opened prompter and Space opened board."
        )
        sys.exit(0)
    if mode == "take":
        p.route(
            "**/api/local/status", lambda r: r.fulfill(json={"openrouterKey": True})
        )
        p.route(
            "**/api/stt/status",
            lambda r: r.fulfill(json={"openai": True, "elevenlabs": False}),
        )
        p.route(
            "**/api/stt/openai-token", lambda r: r.fulfill(json={"value": "fixture"})
        )
        p.route_web_socket(
            "wss://api.openai.com/**", lambda ws: ws.on_message(lambda data: None)
        )
        p.evaluate("localStorage.setItem('prefs:startMode','cloud')")
        p.locator("[data-home-entry=points]").click()
        p.locator(".home-open").click()
        start = p.locator(".action-start .btn.primary")
        start.click()
        for i in range(100):
            if p.locator("[data-take=live]").count():
                break
            if p.locator(".okf-notice-send").is_visible():
                p.locator(".okf-notice-send").click()
            p.wait_for_timeout(120)
        if not p.locator("[data-take=live]").count():
            raise AssertionError(p.locator("body").inner_text()[-3200:])
        assert p.locator('a[href="/home"]').count() == 0
        p.keyboard.press("Escape")
        assert p.locator("[data-take=live]").count() == 1
        start.click()
        p.locator('a[href="/home"]').click()
        p.locator("[data-home-entry=points]").wait_for()
        print("1 packaged take, synthetic audio and local service fixtures; 0 lost")
        sys.exit(0)
    if mode not in ("exercise", "layout"):
        sys.exit(0)
    p.set_viewport_size({"width": 1280, "height": 720})

    def prefs(lang, theme):
        p.evaluate(
            "([lang,theme])=>window.filow.updatePreferences({lang,theme})",
            [lang, theme],
        )
        p.wait_for_function(
            "([l,t])=>document.documentElement.lang===l && document.documentElement.dataset.theme===t",
            arg=[lang, theme],
        )

    if mode == "layout":
        from home_layout import check_home_layout

        check_home_layout(p, prefs, shots)
        sys.exit(0)

    def shot(name):
        p.screenshot(path=str(shots / (name + ".png")))

    def ax():
        p.add_script_tag(path=str(Path.cwd() / "node_modules/axe-core/axe.min.js"))
        v = p.evaluate(
            "async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>[n.target,n.failureSummary])])"
        )
        print("axe", v, flush=True)
        if v:
            shot("axe-diagnostic")
            print(
                p.evaluate(
                    "({lang:document.documentElement.lang,theme:document.documentElement.dataset.theme,zoom:document.body.style.zoom})"
                ),
                flush=True,
            )
        assert not v

    for width, height in [(1280, 720), (1024, 700)]:
        p.set_viewport_size({"width": width, "height": height})
        for lang in ["en", "it", "ru", "ro", "ja"]:
            prefs(lang, "light")
            shot(f"home-light-{lang}-{width}x{height}")
            assert p.locator("h1").evaluate(
                "e=>e.offsetHeight <= 2*parseFloat(getComputedStyle(e).lineHeight)+1"
            ), lang
            for utility in ["settings", "help"]:
                assert p.locator(f"[data-home-entry={utility}]").evaluate(
                    "e=>{const r=e.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight && r.right<=innerWidth}"
                ), lang
    p.set_viewport_size({"width": 1280, "height": 720})
    for lang, theme in [("en", "light"), ("en", "dark"), ("it", "light")]:
        prefs(lang, theme)
        shot("home-" + theme + "-" + lang)
        ax()
    prefs("en", "light")
    board = p.locator('[data-home-entry="board"]')
    board.hover()
    p.locator("h2", has_text="Whiteboard").wait_for()
    assert board.evaluate(
        "e=>getComputedStyle(e).backgroundColor === 'rgb(255, 240, 200)'"
    )
    shot("home-light-en-hover")
    for focus in [False, True]:
        if focus:
            board.focus()
        p.keyboard.press("Escape")
        assert p.locator("h2").inner_text() == "Talking points"
        assert p.evaluate(
            "document.activeElement === "
            + (
                "document.querySelector('[data-home-entry=board]')"
                if focus
                else "document.body"
            )
        )
    for lang in ["en", "it", "ro", "ru", "ja"]:
        prefs(lang, "light")
        p.set_viewport_size({"width": 320, "height": 640})
        for button in rail.all():
            name = button.inner_text()
            button.click()
            assert p.locator("h2").inner_text() == name
            assert p.evaluate(
                "document.activeElement===document.querySelector('h2') && document.documentElement.scrollWidth<=innerWidth"
            )
            p.keyboard.press("Tab")
            assert p.locator(".home-open").evaluate("e=>e===document.activeElement")
    session = ctx.new_cdp_session(p)
    session.send("Emulation.setTouchEmulationEnabled", {"enabled": True})
    for button in rail.all():
        button.scroll_into_view_if_needed()
        box = button.locator("span").bounding_box()
        session.send(
            "Input.dispatchTouchEvent",
            {
                "type": "touchStart",
                "touchPoints": [
                    {
                        "x": box["x"] + box["width"] / 2,
                        "y": box["y"] + box["height"] / 2,
                    }
                ],
            },
        )
        session.send(
            "Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}
        )
        p.wait_for_timeout(100)
        assert p.locator("h2").inner_text() == button.inner_text()
    session.send("Emulation.setTouchEmulationEnabled", {"enabled": False})
    p.set_viewport_size({"width": 1280, "height": 720})
    prefs("en", "light")
    for zoom in [1.25, 1.5]:
        p.evaluate("z=>document.body.style.zoom=z", zoom)
        for language in ["en", "it", "ru", "ro", "ja"]:
            for theme in ["light", "dark"]:
                prefs(language, theme)
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
                ax()
    prefs("en", "light")
    p.evaluate("document.body.style.zoom=1")
    p.emulate_media(forced_colors="active", reduced_motion="reduce")
    p.locator('[data-home-entry="help"]').click()
    assert p.locator(".home-open").is_visible()
    p.emulate_media(forced_colors="none", reduced_motion="no-preference")
    routes = {
        "points": "/",
        "slides": "/",
        "phone": "/",
        "buddy": "native",
        "board": "native",
        "dictation": "/settings/local",
        "daily": "/day-by-day",
        "settings": "/settings",
        "help": "/tour",
    }
    for key, route in routes.items():
        p.locator('[data-home-entry="' + key + '"]').click()
        p.locator(".home-open").click()
        if route == "native":
            suffix = "/okfilow/panel" if key == "buddy" else "/okfilow/whiteboard"

            def opened():
                target = pagewith(suffix)
                if target and target.evaluate("document.visibilityState==='visible'"):
                    return target
                return p if key == "buddy" and "/settings/local" in p.url else None

            dest = until(opened)
            dest.locator("button:visible").first.wait_for()
            dest.screenshot(path=str(shots / ("destination-" + key + ".png")))
            p.bring_to_front()
        else:
            p.wait_for_url(origin + route)
            p.locator("button:visible, a:visible").first.wait_for()
            p.screenshot(path=str(shots / ("destination-" + key + ".png")))
        if route == "/":
            if key == "points":
                p.locator(".edit-points").click()
                assert p.locator('a[href="/home"]').count() == 0
                p.keyboard.press("Escape")
            p.locator('a[href="/home"]').click()
            p.wait_for_url(origin + "/home")
            assert p.locator('[data-home-entry="' + key + '"]').evaluate(
                "e=>e===document.activeElement"
            )
        elif p.url != origin + "/home":
            p.goto(origin + "/home")
        print("destination", key, "ok", flush=True)

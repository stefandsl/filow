"""Run against a private build's web server: python point-answer.py http://127.0.0.1:PORT.
Requires Python Playwright and Chromium (or set CHROMIUM_PATH).
"""
import os
import random
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
bridge = """window.events = {};
const stub = new Proxy({status: async () => ({}), wakeAction: undefined, outbound: undefined,
    computerUse: undefined}, {get: (obj, k) => k in obj ? obj[k] :
    k.startsWith('on') ? cb => {events[k] = cb; return () => {}} : () => {}});
window.okFilow = stub;"""


def check(page):
    rng = random.Random(193)
    page.goto(base + "/okfilow/overlay")
    page.wait_for_function("!!events.onPoint")
    page.evaluate("""() => {
      events.onCursor({x: 100, y: 100}, true, 1);
      events.onText("The marked control appears beside this answer. ".repeat(12));
    }""")
    for i in range(200):
        if i in (0, 100):
            page.evaluate("theme => document.documentElement.dataset.theme = theme",
                          "dark" if i == 0 else "light")
        w, h = rng.randint(600, 1800), rng.randint(400, 1000)
        page.set_viewport_size({"width": w, "height": h})
        x, y = rng.randint(12, w-260), rng.randint(12, h-140)
        rect = dict(left=x, top=y, right=x+rng.randint(20, 250), bottom=y+rng.randint(18, 120))
        page.evaluate("""r => events.onPoint([{x:(r.left+r.right)/2,
            y:(r.top+r.bottom)/2, label:'Control'}], [r])""", rect)
        page.wait_for_function("""r => {
            const box = document.querySelector('.okf-point-target').getBoundingClientRect();
            return box.width > 0 && box.left === r.left && box.top === r.top;
        }""", arg=rect)
        page.clock.fast_forward(6500)
        page.clock.run_for(50)
        target = page.locator(".okf-point-target").bounding_box()
        card = page.locator(".okf-bubble").bounding_box()
        assert target and card, (i, target, card)
        assert card["width"] > 0 and card["height"] > 0
        # Once the flight ends the target is the only reserved rectangle.
        sides = [(w*y, card["y"] + card["height"] <= y),
                 (w*(h-rect["bottom"]), card["y"] >= rect["bottom"]),
                 (h*x, card["x"] + card["width"] <= x),
                 (h*(w-rect["right"]), card["x"] >= rect["right"])]
        largest = max(area for area, _ in sides)
        assert any(fits and area == largest for area, fits in sides), (i, rect, card, sides)
    # A kept pen mark can be far from the last pointer destination.
    page.set_viewport_size({"width": 1366, "height": 768})
    page.evaluate("""() => {
      events.onClear();
      events.onPoint([{x: 200, y: 230, label: 'Control'}],
                     [{left:180, top:215, right:220, bottom:245}]);
      events.onDraw([{kind:'box', x1:300, y1:60, x2:1250, y2:650, screen:1, label:''}]);
    }""")
    page.clock.run_for(50)
    page.clock.fast_forward(6500)
    page.clock.run_for(50)
    card = page.locator(".okf-bubble").bounding_box()
    assert card and (card["y"] >= 650 or card["y"]+card["height"] <= 60 or
                     card["x"] >= 1250 or card["x"]+card["width"] <= 300), card
    assert page.locator(".okf-point-target").is_visible()
    page.evaluate("events.onClear()")
    page.wait_for_function("!document.querySelector('.okf-bubble').hasAttribute('data-pointing')")


def check_panel(browser):
    page = browser.new_page()
    page.add_init_script("""
        localStorage.setItem('prefs:lang', 'en');
        window.events = {};
        window.lastText = '';
        window.testStatus = {
            enabled: true, provider: 'local', voice: 'off', seeScreen: 'on',
            hotkey: 'ctrl+alt', hotkeys: [], color: '#ffb600', keys: [], eyes: [],
            mode: 'idle', dictateChords: [], onboarded: true, offline: true
        };
        const stub = handlers => new Proxy(handlers, {
            get(target, key) {
                if (key in target) return target[key];
                if (key.startsWith('on')) return cb => { events[key] = cb; return () => {}; };
                return () => Promise.resolve(null);
            }
        });
        window.okFilow = stub({
            status: async () => testStatus,
            agents: stub({list: async () => [], start: async () => null}),
            stt: stub({status: async () => ({ready: true})}),
            tts: undefined, outbound: undefined, wakeAction: undefined,
            computerUse: undefined, memory: undefined,
            capture: async () => window.shot,
            point: points => { window.lastPoint = points[0]; },
            text: text => { window.lastText = text; }
        });
    """)
    attempts = []
    recipient = {"id": "openrouter/example", "names": ["Example"]}
    response = "NONE"

    def ask(route):
        grounding = "You answered:" in route.request.post_data_json["question"]
        if response == "revoked" and not grounding:
            assert route.request.headers.get("x-filow-consent") == "ask:" + recipient["id"]
            page.evaluate("window.testStatus.consent = {}")
        if grounding:
            attempts.append(response)
        if grounding and response == "error":
            page.wait_for_function("window.testSpeech?.speaking")
            route.fulfill(status=503, json={"error": "Grounding service unavailable"})
        else:
            answer = "Press Bold." if response == "named" else "This value needs attention."
            route.fulfill(body=response if grounding else answer,
                          headers={"Content-Type": "text/plain", "X-Buddy-Sees": "screen",
                                   "X-Buddy-Provider": "local"})

    page.route("**/api/**", lambda route: route.fulfill(json={}))
    page.route("**/api/buddy/recipients", lambda route: route.fulfill(json={"ask": recipient}))
    page.route("**/api/buddy/ask", ask)
    page.goto(base + "/okfilow/panel")
    page.wait_for_function("!!events.onAskText")
    page.evaluate("""window.shot = {images:['data:image/png;base64,AA=='],
        screens:[{index:1,width:800,height:600,cursor:true}],
        displays:[{index:1,bounds:{x:0,y:0,width:800,height:600}}],elements:[],marked:[]}""")
    for question, response, end, expected in [
        ("What does this error mean?", "NONE", "done", "This value needs attention."),
        ("Summarise this page", "NONE", "done", "This value needs attention."),
        ("Where is the total?", "NONE", "done", "I could not find it on screen."),
        ("Where is Save?", "error", "done",
         "This value needs attention.\n\nCould not get the screen position: Grounding service unavailable"),
        ("Dove si trova Salva?", "NONE", "done", "Non sono riuscito a trovarlo sullo schermo."),
    ]:
        page.evaluate("delete document.documentElement.dataset.okfEnd")
        field = page.locator("input[placeholder]").first
        if response == "error":
            page.evaluate("""() => {
                testStatus.typedVoice = true; testStatus.voice = 'system'; events.onConfig(testStatus);
                window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
                const synth = window.testSpeech = {
                    getVoices: () => [{lang:'en-US', localService:true}],
                    speaking:false, interrupted:false, heard:[],
                    speak(u) {
                        this.speaking = true; u.onstart();
                        setTimeout(() => {
                            if (this.speaking) this.heard.push(u.text);
                            this.speaking = false; u.onend();
                        }, 800);
                    },
                    cancel() { if (this.speaking) this.interrupted = true; this.speaking = false; }
                };
                Object.defineProperty(window, 'speechSynthesis', {value:synth});
            }""")
        field.fill(question)
        field.press("Enter")
        page.wait_for_function("end => document.documentElement.dataset.okfEnd === end", arg=end)
        actual = page.evaluate("lastText")
        assert expected in actual, (question, actual)
        if response == "error":
            assert page.evaluate("testSpeech.heard") == ["This value needs attention."]
            assert not page.evaluate("testSpeech.interrupted")
            page.evaluate("() => { testStatus.typedVoice = false; testStatus.voice = 'off'; events.onConfig(testStatus); }")
        if question.startswith(("What", "Summarise")):
            assert actual == expected and not attempts, (question, actual, attempts)
    page.evaluate("""shot.elements = [{name:'Bold', x1:100, x2:150, y1:200, y2:230, screen:1}]""")
    response = "named"
    page.evaluate("delete document.documentElement.dataset.okfEnd")
    field.fill("How do I format the heading?")
    field.press("Enter")
    page.wait_for_function("document.documentElement.dataset.okfEnd === 'done'")
    assert page.evaluate("window.lastPoint?.label") == "Bold"
    assert "named" not in attempts

    page.evaluate("""id => {
        testStatus.provider = 'cloud'; testStatus.offline = false;
        testStatus.consent = {['ask:' + id]: {state:'granted', at:'now', names:['Example']}};
        events.onConfig(testStatus);
        delete document.documentElement.dataset.okfEnd;
    }""", recipient["id"])
    response = "revoked"
    field.fill("Where is Print?")
    field.press("Enter")
    page.wait_for_function("document.documentElement.dataset.okfEnd === 'done'")
    assert page.evaluate("lastText") == "This value needs attention."
    assert "revoked" not in attempts
    page.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(reduced_motion="reduce")
    page.clock.install()
    page.add_init_script(bridge)
    check_panel(browser)
    check(page)
    print("200 rendered layouts passed, including an open answer after the flight hold")
    browser.close()

def check_home_layout(page, prefs, shots):
    heading = page.locator("#home-name")
    settings = page.locator("[data-home-entry=settings]")
    rows = page.locator("[data-home-entry]")
    page.locator(".home-hub[data-hydrated]").wait_for()
    for width, height in [(1024, 600), (1250, 620), (1280, 800), (1920, 1080)]:
        page.set_viewport_size({"width": width, "height": height})
        for lang in ["en", "it", "ru", "ro", "ja"]:
            for theme in ["light", "dark"]:
                prefs(lang, theme)
                for row in rows.all():
                    row.click()
                    assert heading.inner_text() == row.inner_text()
                    metrics = page.evaluate("""() => ({
                        width: document.documentElement.scrollWidth,
                        height: document.documentElement.scrollHeight,
                        controls: [...document.querySelectorAll('nav button, .home-open')]
                            .every(el => {
                                const r = el.getBoundingClientRect();
                                return r.top >= 0 && r.bottom <= innerHeight &&
                                    r.left >= 0 && r.right <= innerWidth;
                            })
                    })""")
                    assert metrics == dict(width=width, height=height, controls=True), (
                        width, height, lang, theme, row.inner_text(), metrics
                    )
                settings.click()
                assert heading.evaluate("""e => document.activeElement === e &&
                    getComputedStyle(e).outlineStyle === 'none' &&
                    getComputedStyle(e).boxShadow === 'none'""")
                if lang in ["en", "it"]:
                    page.mouse.move(0, 0)
                    page.screenshot(path=shots / f"{lang}-{theme}-{width}x{height}.png")
    # Use a real Tab to establish keyboard modality, then activate the row.
    page.locator("[data-home-entry=daily]").focus()
    page.keyboard.press("Tab")
    assert settings.evaluate("e => document.activeElement === e")
    page.keyboard.press("Enter")
    assert heading.evaluate("""e => document.activeElement === e && e.matches(':focus-visible') &&
        getComputedStyle(e).outlineStyle === 'solid'""")

    for width in [1280, 1440, 1920]:
        page.set_viewport_size({"width": width, "height": 800})
        title, section = page.evaluate("""['h1', 'h2'].map(tag =>
            parseFloat(getComputedStyle(document.querySelector(tag)).fontSize))""")
        assert title >= section, (width, title, section)

    for width, height in [(960, 480), (320, 480)]:
        page.set_viewport_size({"width": width, "height": height})
        prefs("it", "light")
        for row in rows.all():
            row.click()
            assert heading.inner_text() == row.inner_text()
        action = page.locator(".home-open")
        action.scroll_into_view_if_needed()
        bounds = action.bounding_box()
        assert bounds and 0 <= bounds["y"] <= height - bounds["height"], (width, bounds)
        assert page.evaluate("""document.documentElement.scrollWidth <=
            document.documentElement.clientWidth"""), width

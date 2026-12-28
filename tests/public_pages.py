import os
import re
from urllib.parse import urlparse
from xml.etree import ElementTree

from playwright.sync_api import expect, sync_playwright

from browser import Diary, wait_for_storage


def discovery(page, base):
    urls = ("/", "/privacy", "/terms", "/cookies", "/contact")
    robots = page.request.get(base + "/robots.txt")
    assert robots.ok and "Disallow: /api/" in robots.text()
    sitemap = page.request.get(base + "/sitemap.xml")
    assert sitemap.ok
    entries = ElementTree.fromstring(sitemap.body()).findall(".//{*}loc")
    addresses = [node.text for node in entries]
    assert [urlparse(url).path for url in addresses] == list(urls)
    origin = addresses[0].rstrip("/")
    assert "Sitemap: " + origin + "/sitemap.xml" in robots.text()
    titles, descriptions = set(), set()
    for path in urls:
        result = page.request.get(base + path)
        assert result.status == 200 and "text/html" in result.headers["content-type"]
        html = result.text()
        titles.add(re.search(r"<title>(.*?)</title>", html).group(1))
        descriptions.add(
            re.search(r'name="description" content="([^"]+)"', html).group(1)
        )
        assert f'rel="canonical" href="{origin}{path}"' in html
        assert f'property="og:url" content="{origin}{path}"' in html
        assert f'property="og:image" content="{origin}/share.jpg"' in html
        assert 'property="og:image:alt"' in html
    assert len(titles) == len(descriptions) == len(urls)
    for path in ("/thanks", "/auth/google/callback"):
        result = page.request.get(base + path)
        assert result.ok and "noindex,nofollow" in result.text()
    for asset in ("favicon.ico", "favicon-32.png", "apple-touch-icon.png", "share.jpg"):
        response = page.request.get(base + "/" + asset)
        assert response.ok and response.headers["content-type"].startswith("image/")
    result = page.goto(base + "/missing/page")
    assert result.status == 404 and "noindex,nofollow" in result.text()
    expect(page.get_by_text("Nie znaleziono strony", exact=True)).to_be_visible()
    page.get_by_role("link", name="Wróć do aplikacji").click()
    expect(page).to_have_url(base + "/")


def layout(page, base):
    diary = Diary(page)
    for width, height in ((320, 568), (390, 844), (760, 812), (1280, 800)):
        page.set_viewport_size({"width": width, "height": height})
        page.goto(base)
        expect(diary.button("Zobacz demo z przykładowymi danymi")).to_be_visible()
        expect(page.locator(".access-action button")).to_be_in_viewport(ratio=1)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        diary.click("Zarejestruj się")
        expect(page).to_have_title("Utwórz konto · Fitness-Tech")
        if width <= 760:
            action = page.locator(".access-action")
            expect(action).to_have_css("position", "sticky")
            email = page.locator('input[name="email"]')
            expect(email).to_be_in_viewport(ratio=1)
            assert email.evaluate(
                "input => input.getBoundingClientRect().bottom <= document.querySelector('.access-action').getBoundingClientRect().top"
            )
            expect(action.locator("button")).to_be_in_viewport(ratio=1)
            page.evaluate("window.scrollTo(0, 90)")
            expect(action.locator("button")).to_be_in_viewport(ratio=1)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.set_viewport_size({"width": 375, "height": 812})
    for path, name in (
        ("privacy", "Polityka prywatności"),
        ("terms", "Regulamin"),
        ("cookies", "Cookies i pamięć urządzenia"),
        ("contact", "Kontakt"),
    ):
        page.goto(base + "/" + path + "/")
        expect(page.locator("h1")).to_have_text(name)
        expect(page).to_have_title(name + " · Fitness-Tech")
        diary.check_phone_layout()
        diary.click("EN")
        expect(page.locator("html")).to_have_attribute("lang", "en")
        page.reload()
        expect(page.locator("html")).to_have_attribute("lang", "en")
        assert page.title() != name + " · Fitness-Tech"
    page.goto(base + "/thanks")
    expect(diary.button("Zacznij bez konta")).to_be_visible()
    expect(page).to_have_url(base + "/")


def consent(page, base, visits):
    diary = Diary(page)
    expect(diary.button("Bez statystyk")).to_be_visible()
    assert not visits
    diary.click("Bez statystyk")
    page.reload()
    expect(diary.button("Zobacz demo z przykładowymi danymi")).to_be_visible()
    expect(page.locator(".cookie-notice")).to_have_count(0)
    assert not visits
    page.context.add_cookies([{"name": "test", "value": "demo", "url": base}])
    diary.click("Cookies i pamięć urządzenia")
    checkbox = page.get_by_label("Zliczaj odsłony stron publicznych")
    expect(checkbox).not_to_be_checked()
    with page.expect_response("**/api/privacy/visit") as sent:
        checkbox.check()
    assert sent.value.status == 200
    diary.click("Zamknij")
    diary.click("Zacznij bez konta")
    diary.click("Trening")
    expect(page).to_have_title("Trening · Fitness-Tech")
    diary.click("Dieta")
    expect(page).to_have_title("Dieta · Fitness-Tech")
    assert len(visits) == 1
    with page.expect_response("**/api/privacy/visit") as sent:
        page.goto(base + "/cookies?lang=pl&test=private")
    assert sent.value.status == 200
    assert [request.post_data for request in visits] == ["home", "cookies"]
    for request in visits:
        assert request.url == base + "/api/privacy/visit"
        assert not {"referer", "cookie", "authorization"}.intersection(
            request.all_headers()
        )
    page.get_by_label("Zliczaj odsłony stron publicznych").uncheck()
    page.goto(base + "/terms")
    expect(page.locator("h1")).to_have_text("Regulamin")
    assert len(visits) == 2


def run():
    base = os.getenv("JOURNAL_URL", "http://localhost:8080")
    assert base in ("http://localhost:8080", "http://127.0.0.1:8090")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page()
        page.set_default_timeout(6500)
        visits = []
        page.on(
            "request",
            lambda r: (
                visits.append(r) if r.url.endswith("/api/privacy/visit") else None
            ),
        )
        discovery(page, base)
        layout(page, base)
        consent(page, base, visits)
        page.route(
            "**/api/privacy/info",
            lambda route: route.fulfill(
                json={
                    "name": "Test",
                    "email": "support@example.invalid",
                    "address": "Local test",
                }
            ),
        )
        page.goto(base + "/contact")
        expect(page.locator('a[href="mailto:support@example.invalid"]')).to_be_visible()
        page.goto(base)
        diary = Diary(page)
        diary.click("Cookies i pamięć urządzenia")
        offline = page.get_by_label("Pobierz aplikację do pracy offline")
        offline.click()
        expect(offline).to_be_checked(timeout=30000)
        wait_for_storage(page, "() => localStorage.getItem('journal-offline') === 'yes'", timeout=6.5)
        page.context.set_offline(True)
        for path, title in [
            ("terms", "Regulamin"),
            ("privacy", "Polityka prywatności"),
            ("cookies", "Cookies i pamięć urządzenia"),
            ("contact", "Kontakt"),
        ]:
            page.goto(base + "/" + path)
            expect(page.locator("h1")).to_have_text(title)
        browser.close()
    print(
        "Public pages, metadata, 404, analytics consent, navigation and offline pages OK"
    )


if __name__ == "__main__":
    run()

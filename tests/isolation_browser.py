import os
import re
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from browser import Diary, wait_for_storage
from smtp_test import TestSender


def verify_account(diary, sender):
    nickname = "Test" + uuid4().hex[:10]
    email = nickname.lower() + "@example.invalid"
    password = uuid4().hex + "Aa1!"
    diary.page.get_by_label("Akceptuję regulamin Fitness-Tech.").check()
    diary.fill("Adres e-mail", email)
    diary.fill("Nick", nickname)
    diary.fill("Hasło", password)
    diary.fill("Powtórz hasło", password)
    diary.visible("Nick jest dostępny.")
    diary.visible("E-mail jest dostępny.")
    diary.click("Wyślij kod na e-mail")
    diary.captcha()
    diary.visible("Potwierdź e-mail")
    diary.fill("Kod z wiadomości", sender.read(email))
    diary.click("Potwierdź i zaloguj się")
    expect(
        diary.page.get_by_role("heading", name="Dziękujemy za rejestrację")
    ).to_be_visible()
    expect(diary.page.locator('meta[name="robots"]')).to_have_attribute(
        "content", "noindex,nofollow"
    )
    return nickname, email


def register(diary, sender):
    diary.click("Zarejestruj się")
    nickname, email = verify_account(diary, sender)
    expect(diary.page).to_have_url(re.compile(r"/thanks$"))
    diary.page.get_by_label(re.compile("Wyraźnie zgadzam się")).check()
    diary.click("Otwórz dziennik")
    expect(diary.button(nickname)).to_be_visible()
    expect(diary.page).to_have_url(re.compile(r"/$"))
    diary.click("Trening")
    exercise = "Seria" + uuid4().hex[:12]
    diary.fill("Ćwiczenie", exercise)
    diary.click("Dodaj serię")
    diary.visible(exercise)
    wait_for_storage(
        diary.page,
        "name => sessionStorage.getItem('workout')?.includes(name)", arg=exercise
    )
    return [nickname, email, exercise]


def public_cache(page, markers):
    assert page.evaluate(
        """async markers => {
            const paths = [];
            for (const name of await caches.keys()) {
                const cache = await caches.open(name);
                for (const request of await cache.keys()) {
                    const path = new URL(request.url).pathname;
                    if (path.startsWith('/api/') || path.startsWith('/engine/')) return false;
                    paths.push(path);
                    const body = await (await cache.match(request)).text();
                    if (markers.some(m => body.includes(m) || request.url.includes(m))) return false;
                }
            }
            return paths.includes('/index.html') && paths.includes('/data/produkty-pl.tsv')
                && paths.some(path => path.startsWith('/assets/') && path.endsWith('.js'));
        }""",
        markers,
    )


def check_export(page, owner, excluded):
    assert page.evaluate(
        """async ([mine, excluded]) => {
            const response = await fetch('/api/privacy/export');
            if (!response.ok || response.headers.get('cache-control') !== 'no-store') return false;
            const data = await response.text();
            return mine.every(m => data.includes(m)) && excluded.every(m => !data.includes(m));
        }""",
        [owner, excluded],
    )


def no_offline_data(page):
    assert page.evaluate("""async () => {
            for (const path of ['/api/privacy/export', '/api/sets', '/api/auth/me']) {
                const response = await fetch(path).catch(() => null);
                if (response?.ok) return false;
            }
            return true;
        }""")


def clean(page, markers, signed_out=True):
    if signed_out:
        expect(Diary(page).button("Zacznij bez konta")).to_be_visible()
        assert page.evaluate("""() => ['workout', 'workout-rest', 'workout-watch']
                .every(key => sessionStorage.getItem(key) === null)""")
    assert page.evaluate(
        """markers => {
            const data = [
                document.body.innerHTML, JSON.stringify(sessionStorage),
                JSON.stringify(localStorage), ...Array.from(document.querySelectorAll('input, textarea'), el => el.value)
            ].join(' ');
            return markers.every(m => !data.includes(m));
        }""",
        markers,
    )


def demo(diary):
    page = diary.page
    requests = []
    page.on("request", lambda r: requests.append((r.method, r.url)))
    diary.click("Zobacz demo z przykładowymi danymi")
    diary.click("Dieta")
    diary.click("Własny")
    diary.fill("Nazwa posiłku", "Banan testowy")
    diary.fill("Kalorie (kcal)", "90")
    diary.fill("Białko (g)", "1")
    diary.fill("Węglowodany (g)", "20")
    diary.fill("Tłuszcz (g)", "0.5")
    diary.click("Dodaj posiłek")
    diary.visible("Banan testowy")
    diary.click("Kod")
    page.evaluate("""() => {
            const ean5900531000010 = "10100010110100111010011101100010111101011001101010111001011100101110010111001011001101110010101";
            navigator.mediaDevices.getUserMedia = async () => {
                const canvas = document.createElement('canvas');
                canvas.width = 508;
                canvas.height = 240;
                const ctx = canvas.getContext('2d');
                const stream = canvas.captureStream(10);
                const draw = () => {
                    ctx.fillStyle = 'white';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.fillStyle = 'black';
                    Array.from(ean5900531000010).forEach((bit, i) => {
                        if (bit === '1') ctx.fillRect(64 + i * 4, 20, 4, 200);
                    });
                    if (stream.active) requestAnimationFrame(draw);
                };
                draw();
                return stream;
            };
        }""")
    diary.click("Skanuj kamerą")
    diary.click("200 g")
    expect(page.locator(".calculated")).to_contain_text("194 kcal")
    diary.click("Dodaj posiłek")
    expect(page.locator(".logged")).to_have_count(3)
    assert ("POST", page.url + "api/photo") not in requests
    page.reload()


def switch_accounts(context, sender):
    page = context.new_page()
    address = os.getenv("JOURNAL_URL", "http://localhost:8080")
    assert address in ("http://localhost:8080", "http://127.0.0.1:8090")
    label = os.environ.get("OPERATOR_NAME", "")
    if not re.fullmatch("ft-test-[0-9a-f]{24}", label):
        raise RuntimeError("Run against the isolated test stack only")
    info = page.request.get(address + "/api/privacy/info").json()
    if info.get("name") != label:
        raise RuntimeError("The application does not belong to this test run")
    page.goto(address)
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    diary = Diary(page)
    diary.storage()
    demo(diary)
    first = register(diary, sender)
    check_export(page, first, [])
    assert page.request.get(page.url + "api/photo").json() == {"enabled": False}
    second_tab = context.new_page()
    second_tab.goto(address)
    other = Diary(second_tab)
    other.click("Trening")
    other.visible(first[-1])
    other.fill("Ćwiczenie", first[-1])
    wait_for_storage(
        second_tab,
        "name => sessionStorage.getItem('workout')?.includes(name)", arg=first[-1]
    )
    diary.click("Wyloguj")
    for tab in (page, second_tab):
        clean(tab, first)
    public_cache(page, first)
    assert page.request.get(address + "/api/privacy/export").status == 401
    context.set_offline(True)
    no_offline_data(page)
    for tab in (page, second_tab):
        tab.reload()
        clean(tab, first)
    context.set_offline(False)
    page.reload()
    second = register(diary, sender)
    check_export(page, second, first)
    clean(page, first, False)
    second_tab.reload()
    other.click("Trening")
    other.visible(second[-1])
    clean(second_tab, first, False)
    context.set_offline(True)
    second_tab.reload()
    clean(second_tab, first, False)
    diary.click("Wyloguj")
    both = first + second
    for tab in (page, second_tab):
        clean(tab, both)
        tab.reload()
        clean(tab, both)
    assert page.evaluate("localStorage.getItem('journal-logout-pending') === '1'")
    public_cache(page, both)
    no_offline_data(page)
    # Chromium 151 can report online after a reload while Playwright still
    # blocks requests. In that case restoring the network emits no event.
    already_online = page.evaluate("navigator.onLine")
    context.set_offline(False)
    if already_online:
        page.evaluate("window.dispatchEvent(new Event('online'))")
    wait_for_storage(page, "() => !localStorage.getItem('journal-logout-pending')")
    assert page.request.get(address + "/api/auth/me").json() == {}
    for tab in (page, second_tab):
        tab.reload()
        clean(tab, both)
    public_cache(page, both)


def transfer_guest(context, sender):
    address = os.getenv("JOURNAL_URL", "http://localhost:8080")
    page = context.new_page()
    page.set_default_timeout(10000)
    page.goto(address)
    diary = Diary(page)
    diary.click("Zacznij bez konta")
    diary.click("Trening")
    diary.fill("Ćwiczenie", "Wiosłowanie gościa")
    diary.click("Dodaj serię")
    diary.visible("Wiosłowanie gościa")
    diary.click("Dieta")
    diary.click("Kod")
    diary.fill("Kod kreskowy", "5900531000010")
    diary.click("Wyszukaj produkt")
    diary.click("200 g")
    diary.click("Dodaj posiłek")
    diary.click("Gość")
    dialog = page.get_by_role("dialog", name="Zapisz wpisy gościa")
    expect(dialog).to_be_visible()
    assert dialog.evaluate("element => element.scrollWidth <= element.clientWidth + 1")
    expect(dialog.locator(".access-action")).to_have_css("position", "static")
    diary.click("Wróć do trybu gościa")
    expect(dialog).to_be_hidden()
    expect(page.locator(".nutrition .protein")).to_contain_text("22 g")
    diary.click("Gość")
    nickname, _ = verify_account(diary, sender)
    expect(dialog).to_be_visible()
    expect(page).to_have_url(address + "/")
    submit = "Zapisz wpisy i otwórz dziennik"
    expect(diary.button(submit)).to_be_disabled()
    page.get_by_label(re.compile("Wyraźnie zgadzam się")).check()
    attempts = []

    def lost_response(route):
        attempts.append(route.request.post_data_json["guest"]["batchId"])
        if len(attempts) == 1:
            response = route.fetch()
            assert response.ok
            route.abort()
        else:
            route.continue_()

    page.route("**/api/privacy/accept", lost_response)
    diary.click(submit)
    diary.visible("Brak połączenia z serwerem. Spróbuj ponownie.")
    diary.click(submit)
    expect(diary.button(nickname)).to_be_visible()
    assert len(attempts) == 2 and attempts[0] == attempts[1]
    page.reload()
    expect(diary.button(nickname)).to_be_visible()
    diary.click("Trening")
    diary.visible("Wiosłowanie gościa")
    diary.click("Dieta")
    expect(page.locator(".nutrition .protein")).to_contain_text("22 g")
    assert len(page.request.get(address + "/api/meals").json()) == 1
    assert len(page.request.get(address + "/api/sets").json()) == 1
    diary.click("Wyloguj")
    page.close()


def run():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        context = browser.new_context(
            viewport={"width": 375, "height": 812}, has_touch=True
        )
        sender = TestSender()
        sender.controller.start()
        try:
            switch_accounts(context, sender)
            guest = browser.new_context(
                viewport={"width": 375, "height": 812}, has_touch=True
            )
            transfer_guest(guest, sender)
            guest.close()
        finally:
            sender.controller.stop()
            browser.close()
    print("Demo, guest transfer, account isolation, offline logout and public cache OK")


if __name__ == "__main__":
    run()

import json
import os
import re
import uuid
from time import monotonic

from playwright.sync_api import Page, expect, sync_playwright

from smtp_test import TestSender


def wait_for_storage(page: Page, predicate: str, arg=None, *, timeout=30):
    # Poll from Python. wait_for_function uses eval in the page, blocked by our CSP.
    deadline = monotonic() + timeout
    while not page.evaluate(predicate, arg):
        if monotonic() >= deadline:
            raise AssertionError(f"Storage condition not met after {timeout}s: {predicate}")
        page.wait_for_timeout(100)


class Diary:
    def __init__(self, page: Page):
        self.page = page

    def button(self, label):
        buttons = self.page.get_by_role("button", name=label, exact=True)
        navigation = self.page.get_by_role("navigation").get_by_role(
            "button", name=label, exact=True
        )
        return (
            navigation if buttons.count() > 1 and navigation.count() == 1 else buttons
        )

    def click(self, label):
        self.button(label).click()

    def fill(self, label, value):
        self.page.get_by_label(label, exact=True).filter(visible=True).fill(value)

    def visible(self, text):
        expect(self.page.get_by_text(text, exact=True).first).to_be_visible()

    def captcha(self):
        modal = self.page.locator(".captcha-dialog")
        expect(modal).to_be_visible()
        numbers = modal.locator("b").inner_text().split(" + ")
        modal.locator("input").fill(str(sum(map(int, numbers))))
        self.click("Potwierdź wynik")

    def privacy(self):
        self.click("Polityka prywatności")
        dialog = self.page.get_by_role("dialog", name="Polityka prywatności")
        expect(dialog).to_be_visible()
        expect(dialog.get_by_text("Twoje prawa", exact=True)).to_be_attached()
        self.page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()

    def storage(self):
        assert self.page.evaluate("localStorage.length") == 0
        expect(self.button("Zobacz demo z przykładowymi danymi")).to_be_visible()
        expect(self.page.locator(".series")).to_have_count(0)
        self.check_phone_layout()
        self.click("Polityka prywatności")
        with self.page.expect_download() as downloaded:
            self.click("Pobierz tekst")
        document = downloaded.value.path().read_text(encoding="utf-8")
        assert "Polityka prywatności" in document and "Twoje prawa" in document
        with self.page.expect_popup() as popup:
            self.page.get_by_role("link", name="Otwórz w nowej karcie").click()
        policy = popup.value
        expect(policy.locator("h1")).to_have_text("Polityka prywatności")
        expect(policy.locator("form")).to_have_count(0)
        policy.get_by_role("button", name="EN", exact=True).click()
        expect(policy.locator("h1")).to_have_text("Privacy policy")
        policy.reload()
        expect(policy.locator("h1")).to_have_text("Privacy policy")
        policy.close()
        self.page.keyboard.press("Escape")
        self.click("Regulamin")
        with self.page.expect_download() as downloaded:
            self.click("Pobierz tekst")
        assert "Fitness-Tech" in downloaded.value.path().read_text()
        self.click("Zamknij")
        self.click("Cookies i pamięć urządzenia")
        self.check_phone_layout()
        settings = self.page.get_by_label("Zapamiętuj język i motyw")
        offline = self.page.get_by_label("Pobierz aplikację do pracy offline")
        expect(settings).not_to_be_checked()
        expect(offline).not_to_be_checked()
        settings.check()
        offline.click()
        expect(offline).to_be_checked()
        wait_for_storage(self.page, "() => localStorage.getItem('journal-offline') === 'yes'")
        self.click("Zamknij")

    def forget_storage(self):
        self.page.context.set_offline(False)
        self.click("Cookies i pamięć urządzenia")
        self.page.get_by_label("Zapamiętuj język i motyw").uncheck()
        offline = self.page.get_by_label("Pobierz aplikację do pracy offline")
        offline.click()
        expect(offline).not_to_be_checked()
        wait_for_storage(
            self.page,
            "async () => !(await caches.keys()).some(key => key.startsWith('journal-'))"
        )
        assert self.page.evaluate("localStorage.length") == 0
        self.click("Zamknij")

    def check_phone_layout(self):
        original = self.page.viewport_size
        for width in (320, 360, 375, 390, 430, 760):
            self.page.set_viewport_size({"width": width, "height": 812})
            assert self.page.evaluate(
                "document.documentElement.scrollWidth <= innerWidth"
            )
            for button in self.page.locator(".counter button:visible").all():
                box = button.bounding_box()
                assert min(box["width"], box["height"]) >= 44
        self.page.set_viewport_size(original)

    def log_mobile_set(self):
        page = self.page
        screen = page.viewport_size
        kg = page.get_by_label("Ciężar (kg)", exact=True)
        reps = page.get_by_label("Powtórzenia", exact=True)
        save = self.button("Dodaj serię")
        expect(kg).to_have_attribute("inputmode", "decimal")
        expect(reps).to_have_attribute("inputmode", "numeric")
        kg.tap()
        page.set_viewport_size({"width": screen["width"], "height": 396})
        try:
            page.keyboard.type("62,5")
            expect(kg).to_have_value("62,5")
            expect(save).to_be_in_viewport(ratio=1)
            reps.tap()
            page.keyboard.type("8")
            expect(reps).to_have_value("8")
            expect(save).to_be_in_viewport(ratio=1)
            box = save.bounding_box()
            assert box["height"] >= 44
            page.touchscreen.tap(
                box["x"] + box["width"] * 0.7, box["y"] + box["height"] / 2
            )
            expect(page.locator(".set-row")).to_contain_text("62,5 kg × 8")
        finally:
            page.set_viewport_size(screen)
        timer = page.locator(".rest [role=timer]")
        expect(timer).to_be_in_viewport(ratio=1)
        expect(self.button("Wstrzymaj")).to_be_visible()
        expect(timer).not_to_have_text(timer.inner_text())

    def add_entries(self):
        phone = self.page.evaluate("matchMedia('(max-width: 760px)').matches")
        self.click("Plany")
        self.fill("Nazwa planu", "Góra A")
        self.page.locator(".plans > section").get_by_label("Rodzaj treningu").select_option("UPPER")
        self.click("Dodaj ćwiczenie")
        self.fill("Ćwiczenie", "Wiosłowanie")
        self.fill("Ciężar (kg)", "35")
        self.fill("Powtórzenia", "10")
        self.click("Dodaj ćwiczenie")
        self.click("Dodaj plan")
        expect(self.button("Rozpocznij trening")).to_be_visible()
        if phone:
            self.click("Nowy plan")
            expect(self.page.get_by_label("Nazwa planu")).to_be_visible()
            self.click("Moje plany (1)")
            expect(self.button("Rozpocznij trening")).to_be_visible()
        self.click("Trening")
        self.page.get_by_label("Plan treningowy").select_option(label="Góra A")
        workout_type = self.page.locator(".workout").get_by_label("Rodzaj treningu")
        expect(workout_type).to_have_value("UPPER")
        exercise = self.page.get_by_label("Ćwiczenie z planu")
        exercise.select_option("1")
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("35")
        expect(self.page.get_by_label("Powtórzenia", exact=True)).to_have_value("10")
        if phone:
            self.log_mobile_set()
        else:
            self.click("Dodaj serię")
        expect(workout_type).to_be_disabled()
        expect(self.page.get_by_text("Seria 2/3")).to_be_visible()
        exercise.select_option("0")
        expect(self.page.get_by_text("Seria 1/3")).to_be_visible()
        exercise.select_option("1")
        expect(workout_type).to_be_disabled()
        expect(self.page.get_by_text("Seria 2/3")).to_be_visible()
        exercise.select_option("0")
        self.click("Zwiększ Ciężar (kg)")
        self.click("Zmniejsz Powtórzenia")
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("22.5")
        expect(self.page.get_by_label("Powtórzenia", exact=True)).to_have_value("7")
        expect(self.page.get_by_text("Jak ciężka była ta seria?")).to_have_count(0)
        expect(self.page.locator("svg, img")).to_have_count(0)
        self.click("Dodaj serię")
        expect(self.page.get_by_text("Seria 2/3")).to_be_visible()
        self.click("Postępy")
        clock = self.page.locator(".nav-clock")
        if phone:
            expect(clock).to_be_in_viewport()
            expect(clock).to_have_text(re.compile(r"^\d{2}:\d{2}$"))
        else:
            expect(clock).to_be_hidden()
        if phone:
            self.click("Zgadzam się na analizę serii")
        self.visible("Propozycja na 3 tygodnie")
        expect(self.page.locator("tbody tr")).to_have_count(1)
        self.click("Dieta")
        if phone:
            summary = self.page.locator(".nutrition").bounding_box()
            editor = self.page.locator(".food-panel").bounding_box()
            assert summary["y"] + summary["height"] <= editor["y"]
        self.fill("Szukaj produktu", "serek wiejski piatnica")
        self.page.locator(".result").filter(has_text="Serek Wiejski").first.click()
        self.fill("Porcja (g)", "150")
        expect(self.page.locator(".calculated")).to_contain_text("145,5 kcal")
        expect(self.page.locator(".calculated .protein")).to_contain_text("16,5 g")
        self.click("Dodaj posiłek")
        expect(self.page.locator(".logged")).to_have_count(1)
        self.click("Własny")
        self.fill("Nazwa posiłku", "Banan")
        self.page.get_by_label("Rodzaj posiłku").select_option("lunch")
        self.fill("Godzina", "13:15")
        self.fill("Kalorie (kcal)", "90")
        self.fill("Białko (g)", "1")
        self.fill("Węglowodany (g)", "20")
        self.fill("Tłuszcz (g)", "0.5")
        self.click("Dodaj posiłek")
        self.visible("Banan")
        expect(self.page.locator(".nutrition .protein")).to_contain_text("17,5 g")
        expect(self.page.locator(".nutrition > strong")).to_contain_text("235,5 kcal")

    def camera(self):
        def answer(route):
            if route.request.method == "GET":
                return route.fulfill(json={"enabled": True})
            assert route.request.post_data_json["consent"] is True
            assert route.request.post_data_json["image"].startswith("/9j/")
            route.fulfill(
                json={
                    "name": "Owsianka",
                    "calories": 415,
                    "grams": 250,
                    "protein": 15,
                    "fat": 12,
                    "carbs": 62,
                    "fiber": 6,
                    "sugars": 15,
                    "saturatedFat": 4,
                }
            )

        self.page.route("**/api/photo", answer)
        self.click("Skan AI")
        self.click("Otwórz aparat")
        self.click("Zrób zdjęcie")
        expect(self.page.locator(".meal-photo")).to_be_visible()
        expect(self.button("Wyślij do analizy AI")).to_be_disabled()
        self.page.get_by_label(re.compile("Zgadzam się na wysłanie")).check()
        self.click("Wyślij do analizy AI")
        self.captcha()
        self.fill("Porcja (g)", "125")
        expect(self.page.locator(".calculated")).to_contain_text("207,5 kcal")
        expect(self.page.locator(".calculated .protein")).to_contain_text("7,5 g")
        self.click("Popraw dane")
        self.fill("Białko (g)", "18")
        expect(self.page.locator(".calculated .protein")).to_contain_text("9 g")
        self.click("Dodaj posiłek")
        self.visible("Owsianka")
        self.page.unroute("**/api/photo", answer)

    def calculators(self, nickname=None):
        if nickname:
            self.click(nickname)
            expect(self.button("Profil")).to_have_attribute("aria-pressed", "true")
        else:
            self.click("Kalkulatory")
        self.page.get_by_label("Płeć").select_option("male")
        self.fill("Wiek (lata)", "25")
        self.fill("Wzrost (cm)", "180")
        self.fill("Waga (kg)", "80")
        self.click("Masa")
        self.fill("Waga docelowa (kg)", "85")
        expect(self.page.locator(".result-card strong")).to_contain_text("2827 kcal")
        pace = self.page.get_by_label("Tempo zmiany wagi")
        pace.select_option("250")
        expect(self.page.locator(".result-card strong")).to_contain_text("2802 kcal")
        self.visible("+0,25 kg/tydz. · 20 tyg.")
        self.click("Utrzymanie")
        expect(pace).to_have_count(0)
        expect(self.page.locator(".result-card strong")).to_contain_text("2527 kcal")
        self.click("Redukcja")
        self.fill("Waga docelowa (kg)", "75")
        pace.select_option("500")
        self.visible("−0,5 kg/tydz. · 10 tyg.")
        expect(self.page.locator(".result-card strong")).to_contain_text("1977 kcal")
        self.click("Masa")
        self.fill("Waga docelowa (kg)", "85")
        pace.select_option("250")
        if not nickname:
            self.check_phone_layout()
        self.click("Zapisz dane i cel" if nickname else "Ustaw na tę sesję")
        self.visible(
            "Dane i cel zapisane na koncie."
            if nickname
            else "Cel ustawiony na tę sesję."
        )
        if nickname:
            self.click("Kalkulatory")
        expect(self.page.get_by_text("Jak liczymy kalorie?")).to_have_count(0)
        self.click("BMI")
        expect(self.page.locator(".result-card strong")).to_have_text("24,69")
        self.visible("W normie")
        self.fill("Waga (kg)", "81")
        self.visible("Nadwaga")
        self.fill("Waga (kg)", "50")
        self.visible("Niedowaga")
        self.fill("Waga (kg)", "100")
        self.visible("Otyłość I stopnia")
        self.fill("Waga (kg)", "")
        expect(self.page.locator(".bmi-category")).to_have_count(0)
        self.click("1RM")
        self.fill("Ciężar (kg)", "90")
        self.fill("Powtórzenia", "5")
        expect(self.page.locator(".result-card strong")).to_have_text("105 kg")
        self.click("Woda")
        self.click("Użyj propozycji · 1,6 l")
        self.click("Zapisz cel wody" if nickname else "Ustaw na tę sesję")
        self.visible("Ustawiono 1,6 l na dzień.")
        self.click("+250 ml")
        self.visible("0,25 l / 1,6 l")
        self.click("Inna")
        self.fill("Ilość wody (ml)", "350")
        self.click("Dodaj wodę")
        self.visible("0,6 l / 1,6 l")
        self.click("Dieta")
        self.visible("0,6 l / 1,6 l")
        self.page.locator(".water summary").click()
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator(".water .remove").first.click()
        self.visible("0,25 l / 1,6 l")
        self.click("Poprzedni dzień")
        self.visible("0 l / 1,6 l")
        self.click("Dzisiaj")
        self.visible("0,25 l / 1,6 l")
        if not nickname:
            self.click("Dodaj")
            expect(self.page.locator(".food-panel")).to_be_focused()
        self.click("Obiad")
        self.visible("Obiad · 13:15")
        self.visible("Banan")
        self.click("Wszystkie")

    def strength(self):
        self.click("Trening")
        self.page.get_by_label("Plan treningowy").select_option("")
        self.fill("Ćwiczenie", "Martwy ciąg")
        self.fill("Ciężar (kg)", "90")
        self.fill("Powtórzenia", "3")
        self.page.locator(".reserve summary").click()
        reserve = self.page.locator(".reserve select")
        reserve.select_option("2")
        self.click("Dodaj serię")
        self.visible("90 kg × 3 · RIR 2")
        self.fill("Ciężar (kg)", "101.25")
        reserve.select_option("test")
        self.click("Dodaj serię")
        expect(self.page.locator(".workout [role=status]")).to_contain_text(
            "wymaga jednego"
        )
        self.fill("Powtórzenia", "1")
        self.click("Dodaj serię")
        self.visible("101,25 kg × 1 · pomiar 1RM")
        self.click("Kalkulatory")
        self.click("1RM")
        self.page.get_by_label("Ostatnie serie").select_option("1")
        self.visible("Dopasowanie · Brzycki")
        expect(self.page.locator(".method-list .row")).to_have_count(3)
        expect(self.page.locator(".result-card strong")).to_have_text("101,25 kg")
        self.page.get_by_label("Wybierz ćwiczenie").select_option(label="Wiosłowanie")
        self.visible("Wzór startowy · Epley")
        self.click("Postępy")
        self.page.get_by_label("Ćwiczenie").filter(visible=True).select_option(
            "Martwy ciąg"
        )
        if self.page.evaluate("matchMedia('(max-width: 760px)').matches"):
            self.click("Zgadzam się na analizę serii")
        self.visible("Dopasowanie · Brzycki")
        self.visible("Najlepsze potwierdzone 1RM · 101,25 kg")
        expect(self.page.locator("tbody tr td").last).to_have_text("371,25")

    def rest_alert(self):
        self.click("Zacznij bez konta")
        self.click("Trening")
        self.page.evaluate("""
            () => {
                window.permission = "denied";
                Object.defineProperty(Notification, "permission", {get: () => window.permission});
                Notification.requestPermission = async () => window.permission;
                window.shift = 0;
                const current = Date.now;
                Date.now = () => current() + window.shift;
                window.advance = () => {
                    window.shift += 32000;
                    document.dispatchEvent(new Event("visibilitychange"));
                };
                window.alerts = [];
                window.vibrations = [];
                window.tones = 0;
                const tone = AudioContext.prototype.createOscillator;
                AudioContext.prototype.createOscillator = function() {
                    window.tones++;
                    return tone.call(this);
                };
                navigator.vibrate = pattern => window.vibrations.push(pattern);
                ServiceWorkerRegistration.prototype.showNotification = async (title, options) => {
                    window.alerts.push({title, options});
                    document.body.dataset.notifications = String(window.alerts.length);
                };
            }
        """)
        self.click("Włącz powiadomienia")
        self.visible("Zezwól na powiadomienia w ustawieniach strony.")
        self.page.evaluate('window.permission = "granted"')
        self.click("Włącz powiadomienia")
        expect(self.button("Wyłącz powiadomienia")).to_be_visible()
        self.page.get_by_label("Długość przerwy").select_option("30")
        self.click("Start")
        self.click("Wstrzymaj")
        self.page.evaluate("advance()")
        self.click("Resetuj")
        self.page.evaluate("advance()")
        assert self.page.evaluate("alerts.length + vibrations.length + tones") == 0
        self.click("Dodaj serię")
        expect(self.button("Wstrzymaj")).to_be_visible()
        self.click("Dieta")
        expect(self.page).to_have_title("Dieta · Fitness-Tech")
        self.page.evaluate("advance()")
        expect(self.page.locator(".rest-notice")).to_contain_text("Koniec przerwy")
        expect(self.page.locator("body")).to_have_attribute("data-notifications", "1")
        expect(self.page).to_have_title("Koniec przerwy · Fitness-Tech")
        self.page.evaluate("advance()")
        assert self.page.evaluate("alerts.length") == 1
        assert self.page.evaluate("alerts[0].title") == "Koniec przerwy"
        assert self.page.evaluate("vibrations") == [[220, 100, 220]]
        assert self.page.evaluate("tones") == 2
        self.click("OK")
        expect(self.page).to_have_title("Dieta · Fitness-Tech")
        self.click("Trening")
        self.click("Wycisz")
        self.click("Wyłącz powiadomienia")
        self.click("Start")
        expect(self.button("Wstrzymaj")).to_be_visible()
        self.page.evaluate("advance()")
        self.click("OK")
        assert self.page.evaluate("alerts.length + vibrations.length + tones") == 4
        self.page.reload()

    def guest(self):
        expect(self.page.locator("html")).to_have_attribute("data-theme", "day")
        self.click("Tryb nocny")
        expect(self.page.locator("html")).to_have_attribute("data-theme", "night")
        self.click("Zacznij bez konta")
        self.click("Trening")
        self.click("Poprzedni dzień")
        self.click("Dzisiaj")
        expect(self.button("Następny dzień")).to_be_disabled()
        self.check_phone_layout()
        self.add_entries()
        self.click("Skan AI")
        self.visible(
            "Skan AI wymaga logowania. Możesz użyć kodu kreskowego lub bazy PL."
        )
        self.calculators()
        self.strength()
        self.click("Dieta")
        self.click("Posiłki (2)")
        expect(self.page.locator(".meals")).to_be_focused()
        expect(self.page.locator(".meals h2")).to_be_in_viewport()
        assert self.page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert set(self.page.evaluate("Object.keys(localStorage)")) == {
            "journal-theme",
            "journal-language",
            "journal-settings",
            "journal-offline",
        }
        assert self.page.evaluate("localStorage.getItem('journal-theme')") == "night"
        assert self.page.evaluate("sessionStorage.length") == 0
        self.page.reload()
        self.click("Zacznij bez konta")
        self.click("Trening")
        expect(self.page.locator("html")).to_have_attribute("data-theme", "night")
        self.click("Tryb dzienny")
        expect(self.page.locator("html")).to_have_attribute("data-theme", "day")
        self.visible("Dodaj pierwszą serię w tym dniu.")
        self.click("Dieta")
        self.visible("Brak posiłków w tym dniu.")
        self.visible("0 l / 2 l")
        expect(self.page.locator(".balance")).to_have_count(0)
        self.click("Plany")
        expect(self.button("Rozpocznij trening")).to_have_count(0)
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.click("Wyjdź")

    def account(self, sender):
        email = uuid.uuid4().hex + "@example.invalid"
        password = uuid.uuid4().hex[:4] + "Aa1!"
        self.click("Zarejestruj się")
        self.privacy()
        expect(self.page.locator(".series")).to_have_count(0)
        self.page.get_by_label("Akceptuję regulamin Fitness-Tech.").check()
        self.fill("Adres e-mail", email)
        nickname = "Test_" + uuid.uuid4().hex[:10]
        self.fill("Nick", nickname)
        for weak in (password[1:], "12345678", "a" * 17, "Ż" * 35 + "a1!"):
            self.fill("Hasło", weak)
            self.fill("Powtórz hasło", weak)
            expect(self.button("Wyślij kod na e-mail")).to_be_disabled()
        self.fill("Hasło", password)
        self.visible("Hasła różnią się od siebie.")
        expect(self.button("Wyślij kod na e-mail")).to_be_disabled()
        self.fill("Powtórz hasło", password)
        self.click("Pokaż hasło")
        expect(self.page.locator("#password")).to_have_attribute("type", "text")
        expect(self.page.locator("#confirmation")).to_have_attribute("type", "password")
        self.fill("Nick", "ab")
        expect(self.button("Wyślij kod na e-mail")).to_be_disabled()
        self.fill("Nick", nickname)
        self.visible("Nick jest dostępny.")
        self.visible("E-mail jest dostępny.")
        self.click("Wyślij kod na e-mail")
        self.captcha()
        self.visible("Potwierdź e-mail")
        self.visible(email)
        self.fill("Kod z wiadomości", sender.read(email))
        self.click("Potwierdź i zaloguj się")
        expect(self.button("Otwórz dziennik")).to_be_disabled()
        self.page.get_by_label(re.compile("Wyraźnie zgadzam się")).check()
        self.click("Otwórz dziennik")
        expect(self.button(nickname)).to_be_visible()
        self.privacy()
        self.click(nickname)
        expect(self.button("Profil")).to_have_attribute("aria-pressed", "true")
        self.check_phone_layout()
        self.click("Zmień nick")
        old = nickname
        nickname = "Żuk." + uuid.uuid4().hex[:8]
        expect(self.page.locator(".security input[name=nickname]")).to_have_value(old)
        self.fill("Nick", nickname)
        self.click("Wyślij kod na e-mail")
        self.captcha()
        expect(self.button("Potwierdź zmianę nicku")).to_be_visible()
        code = sender.read(email)
        expect(self.button(old)).to_be_visible()
        self.check_phone_layout()
        self.fill("Kod z wiadomości", "000000" if code != "000000" else "111111")
        self.click("Potwierdź zmianę nicku")
        self.visible("Nieprawidłowy kod. Sprawdź najnowszą wiadomość.")
        self.page.reload()
        self.click(old)
        self.click("Zmień nick")
        self.fill("Kod z wiadomości", code)
        self.click("Potwierdź zmianę nicku")
        expect(self.button(nickname)).to_be_visible()
        self.click("Zmień hasło")
        new = uuid.uuid4().hex[:6] + "Aa1!"
        self.fill("Obecne hasło", password + "x")
        self.fill("Nowe hasło", new)
        self.fill("Powtórz nowe hasło", new + "x")
        expect(self.button("Zapisz nowe hasło")).to_be_disabled()
        self.fill("Powtórz nowe hasło", new)
        expect(self.page.locator(".security input[type=password]")).to_have_count(3)
        self.check_phone_layout()
        self.click("Zapisz nowe hasło")
        self.visible("Obecne hasło jest nieprawidłowe.")
        self.fill("Obecne hasło", password)
        self.click("Zapisz nowe hasło")
        self.visible("Hasło zostało zmienione.")
        password = new
        self.add_entries()
        self.click("Trening")
        self.fill("Ciężar (kg)", "31.25")
        self.page.reload()
        self.visible("Przywrócono trening po odświeżeniu.")
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("31.25")
        expect(self.page.get_by_text("Seria 2/3")).to_be_visible()
        expect(self.button("Wstrzymaj")).to_be_visible()
        self.click("Zakończ plan")
        self.fill("Ćwiczenie", "Wiosłowanie")
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("35")
        self.click("Dieta")
        self.calculators(nickname)
        self.strength()
        records = self.page.request.get(self.page.url + "api/sets/records").json()
        best = next(row for row in records if row["exercise"] == "Martwy ciąg")
        assert best["estimatedMax"] == best["testedMax"] == 101.25
        assert best["method"] == "Brzycki"
        self.click("Wyloguj")
        self.click("Zarejestruj się")
        self.privacy()
        expect(self.page.locator(".series")).to_have_count(0)
        self.page.get_by_label("Akceptuję regulamin Fitness-Tech.").check()
        self.fill("Adres e-mail", email.upper())
        self.fill("Nick", nickname.lower())
        self.fill("Hasło", password)
        self.fill("Powtórz hasło", password)
        self.visible("Ten e-mail jest już zajęty.")
        self.visible("Ten nick jest już zajęty.")
        expect(self.button("Wyślij kod na e-mail")).to_be_disabled()
        self.check_phone_layout()
        self.fill("Nick", "Inny" + uuid.uuid4().hex[:8])
        self.visible("Nick jest dostępny.")
        expect(self.button("Wyślij kod na e-mail")).to_be_disabled()
        self.fill("Adres e-mail", uuid.uuid4().hex + "@example.invalid")
        self.visible("E-mail jest dostępny.")
        expect(self.button("Wyślij kod na e-mail")).to_be_enabled()
        self.click("Zaloguj się")
        self.fill("E-mail lub nick", nickname.swapcase())
        self.fill("Hasło", password)
        requests = []

        def capture(request):
            if "/api/" in request.url and request.method == "GET":
                requests.append(request.url.split("/api/")[1])

        self.page.on("request", capture)
        self.click("Zaloguj się")
        self.captcha()
        expect(self.button(nickname)).to_be_visible()
        expect(self.page.locator(".dashboard .daily-macros")).to_be_visible()
        self.page.remove_listener("request", capture)
        assert sorted(path.split("?")[0] for path in requests) == [
            "energy",
            "meals",
            "movement",
            "overview",
            "sets",
            "start",
            "water",
        ]
        assert all(
            "from=" in path and "to=" in path
            for path in requests
            if path.startswith(("water", "meals", "sets"))
        )
        energy_path = next(path for path in requests if path.startswith("energy?days="))
        energy = self.page.request.get(self.page.url + "api/" + energy_path)
        assert energy.ok and any(item["perKg"] > 0 for item in energy.json().values())
        expect(self.page.locator(".active-energy .set-calories").first).to_contain_text("Wykonane serie")
        self.fill("Kroki dzisiaj", "7123")
        self.click("Zapisz aktywność dnia")
        self.visible("Zapisano aktywność")
        self.page.reload()
        expect(self.page.get_by_label("Kroki dzisiaj")).to_have_value("7123")
        self.page.locator(".week-controls button").nth(1).click()
        expect(self.page.locator(".week-bars")).to_contain_text("7123")
        self.click("Usuń wpis aktywności")
        self.visible("Usunięto wpis")
        self.click("Trening")
        self.visible("Wyciskanie na ławce")
        self.page.reload()
        self.click("Trening")
        self.visible("Wyciskanie na ławce")
        self.visible("90 kg × 3 · RIR 2")
        self.visible("101,25 kg × 1 · pomiar 1RM")
        self.click("Dieta")
        self.visible("Banan")
        self.visible("Obiad · 13:15")
        self.visible("0,25 l / 1,6 l")
        expect(self.page.locator(".balance")).to_contain_text("2566,5 kcal")
        expect(self.page.locator(".nutrition .protein")).to_contain_text("17,5 / 140 g")
        expect(self.page.locator(".nutrition > strong")).to_contain_text("235,5 kcal")
        self.click("Kalkulatory")
        expect(self.page.get_by_label("Waga docelowa (kg)")).to_have_value("85")
        expect(self.page.get_by_label("Tempo zmiany wagi")).to_have_value("250")
        self.click("Postępy")
        self.click("Waga")
        self.visible("+0,25 kg/tydz.")
        self.click("Kalkulatory")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.click("Usuń dane i cel kalorii")
        self.visible("Usunięto dane i cel kalorii.")
        self.page.reload()
        self.click("Dieta")
        self.visible("0,25 l / 1,6 l")
        expect(self.page.locator(".balance")).to_have_count(0)
        self.click("Plany")
        expect(self.button("Rozpocznij trening")).to_be_visible()
        self.extensions(sender, email, nickname)

    def separate_sessions(self):
        self.click("Zacznij bez konta")
        self.fill("Waga do obliczeń (kg)", "80")
        for weight in ["60", "95"]:
            self.click("Trening")
            self.fill("Ćwiczenie", "Wyciskanie na ławce")
            self.fill("Ciężar (kg)", weight)
            self.fill("Powtórzenia", "8")
            self.click("Dodaj serię")
            self.click("Zakończ trening")
            self.click("Dziś")
            first = self.page.locator(".active-energy .energy-exercise").filter(has_text="60 kg")
            if weight == "60":
                original = first.text_content()
                self.fill("Waga do obliczeń (kg)", "88")
            expect(first).to_have_text(original)
        self.page.reload()

        self.click("Zacznij bez konta")
        for kg in ["80", "81"]:
            self.fill("Waga do obliczeń (kg)", kg)
            self.click("Trening")
            self.fill("Ćwiczenie", "Pompki")
            self.click(f"Użyj masy ciała · {kg} kg")
            self.fill("Powtórzenia", "15")
            self.click("Dodaj serię")
            self.click("Zakończ trening")
            recap = self.page.locator(".recap")
            expect(recap).to_be_visible()
            expect(recap).not_to_contain_text("Rekord ciężaru")
            self.click("Dziś")
        self.click("Postępy")
        self.visible("Najwięcej powtórzeń w serii")
        self.check_phone_layout()
        self.page.reload()

    def live_energy(self):
        self.click("Zacznij bez konta")
        self.fill("Waga do obliczeń (kg)", "80")
        self.click("Trening")
        self.fill("Ćwiczenie", "RDL")
        self.fill("Ciężar (kg)", "70")
        self.fill("Powtórzenia", "8")
        self.page.evaluate("window.tick = Date.now(); Date.now = () => window.tick")
        self.click("Włącz stoper")
        self.click("Dodaj serię")
        live = self.page.locator(".live-kcal")
        expect(live).to_have_text("≈ 3 kcal")
        self.page.evaluate("window.tick += 600000")
        expect(live).to_have_text("≈ 13 kcal")
        if self.page.locator(".rest-notice button").is_visible():
            self.click("OK")
        self.click("Pauza")
        self.page.evaluate("window.tick += 300000")
        self.click("Zakończ trening")
        self.click("Dziś")
        panel = self.page.locator(".active-energy .set-calories")
        expect(panel.locator(".energy-clock strong")).to_have_text("10:00")
        expect(panel.locator(".row b").first).to_have_text("≈ 13 kcal")
        self.page.reload()

    def workout_energy(self):
        self.click("Zacznij bez konta")
        self.fill("Waga do obliczeń (kg)", "80")
        self.fill("Kroki dzisiaj", "6000")
        self.click("Plany")
        form = self.page.locator(".plans > section")
        self.fill("Nazwa planu", "Nogi A")
        form.get_by_label("Rodzaj treningu").select_option("LEGS")
        form.get_by_label("Intensywność treningu").select_option("high")
        for exercise, kg, reps in [("RDL", "70", "8"), ("Przysiady", "90", "10"), ("Wykroki", "20", "12")]:
            self.fill("Ćwiczenie", exercise)
            self.fill("Ciężar (kg)", kg)
            self.fill("Powtórzenia", reps)
            self.click("Dodaj ćwiczenie")
        self.click("Dodaj plan")
        self.click("Rozpocznij trening")
        training = self.page.locator(".workout")
        expect(training.get_by_label("Intensywność treningu")).to_have_value("high")
        for _ in range(5):
            self.click("Dodaj serię")
        self.click("Zakończ trening")
        recap = self.page.locator(".recap")
        expect(recap).to_contain_text("3480 kg")
        expect(recap).to_contain_text("Tył ud i pośladki")
        self.check_phone_layout()
        self.click("Dziś")
        panel = self.page.locator(".active-energy")
        expect(panel.get_by_label("Rodzaj treningu")).to_have_value("LEGS")
        intensity = panel.get_by_label("Intensywność treningu")
        expect(intensity).to_have_value("high")
        expect(panel.locator(".energy-exercise")).to_have_count(2)
        expect(panel).not_to_contain_text("Wykroki")
        expect(panel).to_contain_text("3 × 8 × 70 kg")
        expect(panel).to_contain_text("2 × 10 × 90 kg")
        expect(panel.locator(".energy-total")).to_contain_text("178 kcal")
        intensity.select_option("peak")
        expect(panel.locator(".energy-total")).to_contain_text("179 kcal")
        expect(panel).to_contain_text("Tył ud i pośladki")
        expect(panel).to_contain_text("Uda i pośladki")
        intensity.select_option("regular")
        expect(panel.locator(".energy-total")).to_contain_text("176 kcal")
        panel.get_by_text("Popraw czas treningu", exact=True).click()
        self.fill("Czas (min)", "45")
        self.click("Zapisz czas")
        expect(panel.locator(".energy-total")).to_contain_text("220 kcal")
        panel.get_by_label("Aktywność w przerwach").select_option("STILL")
        expect(panel.locator(".energy-total")).to_contain_text("192 kcal")
        panel.get_by_text("Odejmij kroki z treningu", exact=True).click()
        self.fill("Kroki z treningu w dziennej sumie", "600")
        expect(panel.locator(".energy-total")).to_contain_text("176 kcal")
        self.check_phone_layout()
        self.page.reload()

    def demo(self):
        self.click("Zobacz demo z przykładowymi danymi")
        self.visible("Trening na dziś")
        self.privacy()
        self.check_phone_layout()
        self.fill("Waga do obliczeń (kg)", "80")
        self.fill("Kroki dzisiaj", "6000")
        expect(self.page.get_by_label("Trening siłowy (min)")).to_have_count(0)
        expect(self.page.locator(".energy-result")).to_contain_text("Kroki")
        expect(self.page.locator(".energy-exercise")).to_contain_text("1 × 8 × 60 kg")
        expect(self.page.locator(".energy-total")).to_contain_text("164 kcal")
        self.click("Historia")
        types = self.page.locator(".history").get_by_label("Rodzaj treningu")
        types.select_option("PULL")
        expect(self.page.locator(".history-item")).to_have_count(0)
        types.select_option("UPPER")
        expect(self.page.locator(".history-item").first).to_contain_text("Góra")
        expect(self.page.locator(".heatmap button")).to_have_count(91)
        self.page.locator('.heatmap button[data-level="1"]').last.click()
        expect(self.page.locator(".history-item")).to_have_count(1)
        self.check_phone_layout()
        expect(self.page.locator(".guest")).to_contain_text("Dane przykładowe")
        self.click("Postępy")
        self.click("Waga")
        expect(self.page.locator(".weight-chart")).to_be_visible()
        self.check_phone_layout()
        self.click("Raporty")
        self.click("Miesiąc")
        self.check_phone_layout()
        self.click("Rekordy")
        self.visible("Rekordy ciężaru")
        self.click("Dieta")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.click("Kopiuj z poprzedniego dnia (1)")
        expect(self.page.locator(".logged")).to_have_count(2)
        self.click("Plany")
        self.check_phone_layout()
        with self.page.expect_download() as downloaded:
            self.click("Eksportuj plan JSON")
        source = self.page.locator(".import-plan input")
        source.set_input_files(
            {"name": "bad.json", "mimeType": "application/json", "buffer": b"{}"}
        )
        expect(self.page.locator(".import-plan [role=alert]")).to_be_visible()
        source.set_input_files(
            {
                "name": "plan.json",
                "mimeType": "application/json",
                "buffer": downloaded.value.path().read_bytes(),
            }
        )
        self.fill("Nazwa kopii", "Plan B")
        self.click("Dodaj jako nowy plan")
        expect(self.button("Eksportuj plan JSON")).to_have_count(2)
        self.page.reload()

    def extensions(self, sender, email, nickname):
        self.click("Zaplanuj trening")
        expect(self.button("Zacznij")).to_be_visible()
        self.page.reload()
        self.click("Plany")
        self.click("Zacznij")
        self.page.locator(".set-row").first.get_by_text("Edytuj serię").click()
        self.page.locator('.edit-set [name="exercise"]').fill("Przysiad testowy")
        self.click("Zapisz serię")
        self.visible("Przysiad testowy")
        self.click("Dieta")
        row = self.page.locator(".logged").filter(has_text="Banan")
        row.get_by_text("Edytuj posiłek").click()
        row.get_by_label("Nazwa posiłku").fill("Banan testowy")
        self.click("Zapisz posiłek")
        self.visible("Banan testowy")
        row.get_by_text("Do ulubionych").click()
        self.visible("Zapisano w ulubionych.")
        self.page.reload()
        self.click("Dieta")
        self.page.get_by_text("Ulubione (1)", exact=True).click()
        self.page.locator(".meal-shortcuts").get_by_text("Dodaj", exact=True).click()
        expect(self.page.locator(".logged")).to_have_count(3)
        self.click("Postępy")
        self.click("Waga")
        self.fill("Wynik (kg)", "83.5")
        self.click("Dodaj pomiar")
        self.visible("Zapisano pomiar.")
        self.click("Raporty")
        with self.page.expect_download() as downloaded:
            self.click("Pobierz CSV")
        csv = downloaded.value.path().read_text(encoding="utf-8-sig")
        assert "Przysiad testowy" in csv and "83,5" in csv and "Banan testowy" in csv
        self.page.emulate_media(media="print")
        expect(self.page.locator(".print-entries")).to_be_visible()
        assert self.page.pdf().startswith(b"%PDF")
        self.page.emulate_media(media="screen")
        self.click("Plany")
        self.click("Edytuj plan")
        self.fill("Nazwa planu", "Nowy trening A")
        self.button("Zmień").first.click()
        self.fill("Ciężar (kg)", "32")
        self.click("Zapisz ćwiczenie")
        self.click("Zapisz plan")
        expect(
            self.page.locator(".plans h2").filter(has_text="Nowy trening A")
        ).to_be_visible()
        self.page.reload()
        self.click("Plany")
        expect(self.button("Zacznij")).to_be_visible()
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.click("Rozpocznij trening")
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("32")
        self.click("Dieta")
        self.click("Moje przepisy")
        self.click("Nowy przepis")
        self.fill("Nazwa przepisu", "Śniadanie testowe")
        for code in ("5900531000010", "5902057001748"):
            self.fill("Szukaj produktu", code)
            self.page.locator(".result").first.click()
        expect(self.page.locator(".ingredient")).to_have_count(2)
        self.fill("Liczba porcji", "2")
        self.fill("Waga całości (g)", "200")
        self.check_phone_layout()
        self.click("Zapisz przepis")
        self.visible("Śniadanie testowe")
        self.page.reload()
        self.click("Dieta")
        self.click("Moje przepisy")
        self.click("Dodaj porcję")
        expect(self.page.get_by_label("Porcja (g)")).to_have_value("100")
        self.click("Dodaj posiłek")
        expect(self.page.locator(".logged")).to_have_count(4)
        self.visible("Śniadanie testowe")
        self.page.locator(".recent-products summary").click()
        self.page.locator(".recent-products button").first.click()
        expect(self.page.get_by_label("Porcja (g)")).to_have_value("150")
        self.click("Trening")
        self.click("Dodaj serię")
        expect(self.page.get_by_text("Seria 2/3")).to_be_visible()
        self.click("Pauza")
        self.page.reload()
        self.click("Wznów")
        self.click("Zakończ trening")
        expect(self.page.locator(".history-item .tag").first).to_be_visible()
        self.page.reload()
        self.click("Historia")
        expect(self.page.locator(".history-item .tag").first).to_be_visible()
        self.button("Powtórz trening").first.click()
        expect(self.page.get_by_label("Ciężar (kg)", exact=True)).to_have_value("32")
        expect(self.page.locator(".set-row")).to_have_count(5)
        self.click("Postępy")
        self.click("Obwody")
        self.fill("Obwód (cm)", "84.5")
        self.click("Dodaj pomiar")
        self.visible("84,5 cm")
        self.page.reload()
        self.click("Postępy")
        self.click("Obwody")
        self.visible("84,5 cm")
        self.click("Wyloguj")
        self.click("Nie pamiętam hasła")
        self.fill("Adres e-mail", email)
        self.click("Wyślij kod odzyskiwania")
        self.captcha()
        self.visible("Kod odzyskiwania")
        self.fill("Kod odzyskiwania", sender.read(email, 8))
        new = "Aa1!" + uuid.uuid4().hex[:8]
        self.fill("Nowe hasło", new)
        self.fill("Powtórz nowe hasło", new)
        self.click("Ustaw nowe hasło")
        self.visible("Hasło zmienione. Zaloguj się ponownie.")
        self.fill("E-mail lub nick", email)
        self.fill("Hasło", new)
        self.click("Zaloguj się")
        self.captcha()
        self.click("Dieta")
        self.camera()
        self.click(nickname)
        self.click("Twoje dane")
        with self.page.expect_download() as downloaded:
            self.page.get_by_text("Pobierz moje dane (JSON)").click()
        export = json.loads(downloaded.value.path().read_text())
        assert export["account"]["email"] == email
        assert "password_hash" not in export["account"]
        assert any(row["name"] == "Owsianka" for row in export["meals"])
        self.click("Usuń konto")
        self.fill("Obecne hasło", new)
        self.fill("Wpisz USUŃ", "USUŃ")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.click("Usuń konto na stałe")
        self.visible("Konto zostało usunięte.")

    def languages(self):
        self.click("EN")
        self.page.reload()
        expect(self.page.locator("html")).to_have_attribute("lang", "en")
        expect(self.button("View demo with sample data")).to_be_visible()
        self.visible("Guest entries disappear when you leave or refresh the page.")
        self.click("Start without an account")
        self.click("Workout")
        self.fill("Exercise", "Trening")
        self.click("Add set")
        expect(self.page.locator(".set-row")).to_have_count(1)
        self.click("Food")
        self.click("My recipes")
        self.click("New recipe")
        self.fill("Recipe name", "My oats")
        self.page.locator(".result").first.click()
        self.check_phone_layout()
        self.click("PL")
        expect(self.page.get_by_label("Nazwa przepisu")).to_have_value("My oats")
        self.click("Trening")
        expect(self.page.locator(".set-row b")).to_have_text("Trening")
        self.page.reload()
        expect(self.button("Zacznij bez konta")).to_be_visible()

    def offline(self):
        expect(self.button("Zacznij bez konta")).to_be_visible()
        self.page.context.set_offline(True)
        self.page.reload()
        self.click("Zacznij bez konta")
        self.click("Trening")
        self.click("Dodaj serię")
        self.visible("Wyciskanie na ławce")
        self.click("Dieta")
        self.click("Kod")
        self.fill("Kod kreskowy", "5900531000010")
        self.click("Wyszukaj produkt")
        self.click("200 g")
        expect(self.page.locator(".calculated")).to_contain_text("194 kcal")
        self.click("Dodaj posiłek")
        expect(self.page.locator(".nutrition .protein")).to_contain_text("22 g")
        urls = self.page.evaluate("""
            async () => {
                const keys = await caches.keys();
                const cache = await caches.open(keys.find(key => key.startsWith("journal-")));
                return (await cache.keys()).map(request => new URL(request.url).pathname);
            }
        """)
        assert "/index.html" in urls
        assert not any(url.startswith(("/api/", "/engine/")) for url in urls)


def run():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
            ],
        )
        page = browser.new_page(viewport={"width": 375, "height": 812}, has_touch=True)
        page.goto(os.getenv("JOURNAL_URL", "http://localhost:8080"))
        page.evaluate("navigator.serviceWorker.ready.then(() => true)")
        expect(page).to_have_title("Fitness-Tech · Trening i dieta")
        expect(page.locator(".brand")).to_have_text("Fitness-Tech")
        manifest = page.request.get(page.url + "manifest.webmanifest").json()
        assert manifest["short_name"] == manifest["name"] == "Fitness-Tech"
        diary = Diary(page)
        diary.storage()
        diary.rest_alert()
        diary.demo()
        diary.workout_energy()
        diary.separate_sessions()
        diary.live_energy()
        diary.guest()
        page.set_viewport_size({"width": 1280, "height": 900})
        sender = TestSender()
        sender.controller.start()
        try:
            diary.account(sender)
        finally:
            sender.controller.stop()
        diary.languages()
        diary.offline()
        diary.forget_storage()
        browser.close()


if __name__ == "__main__":
    run()

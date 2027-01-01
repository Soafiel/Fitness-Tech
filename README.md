# Fitness-Tech

Fitness-Tech to dziennik treningów siłowych i diety na komputer i telefon.

- **Trening** — planowanie ćwiczeń, zapis serii i pomiar czasu przerw.
- **Analiza siły** — szacowanie maksymalnego ciężaru na jedno powtórzenie (1RM), wykrywanie stagnacji i dobór obciążeń na podstawie wyników i zmęczenia.
- **Dieta** — skanowanie kodów kreskowych, własne przepisy i dzienny bilans kalorii, białka, tłuszczów i węglowodanów.
- **Aktywne kalorie** — [kroki](https://pubmed.ncbi.nlm.nih.gov/30654810/) z telefonu lub wpisane ręcznie i szacunki dla każdego ćwiczenia. Suma serii pomija przerwy. Wynik według czasu obejmuje cały trening. Nie dodajemy tych wyników do siebie ani do celu diety.

Dla [8 ćwiczeń](https://doi.org/10.1371/journal.pone.0181311) używamy masy ciała, liczby powtórzeń, szacowanego tempa i obciążenia względem 1RM. Interpolacja w zakresie 12–80% i skalowanie według masy to założenia aplikacji. Powyżej 80% stosujemy pułap 80%. Przy braku danych korzystamy z [MET](https://pacompendium.com/conditioning-exercise/) i 4 s na powtórzenie.

## Wygląd aplikacji

Na ekranie **Dziś** widać plan treningu, ostatnie rekordy, bilans kalorii i ilość wypitej wody. W zakładce **Postępy** można porównać wyniki siłowe i zmiany masy ciała na wykresach.

Na komputerze panel ma dwie kolumny i górne menu. Na telefonie widoki są jednokolumnowe, z nawigacją na dole. Do wyboru są dwa motywy — jasny z czerwonymi akcentami i ciemnozielony.

## Architektura i technologie

Wersja webowa i mobilna korzystają z tych samych usług. Nginx przekazuje żądania `/api/` do aplikacji Spring Boot, która zapisuje dane w PostgreSQL. Żądania `/engine/` trafiają do usługi analitycznej FastAPI.

| Część projektu | Zadanie | Języki i technologie |
| --- | --- | --- |
| [Przeglądarka](web/) | Responsywna aplikacja PWA | TypeScript, React, Vite, HTML, CSS |
| [Telefon](mobile/) | Android i iOS, odczyt kroków | TypeScript, React Native, Expo, Kotlin, Swift |
| [API](api/) | Konta, treningi, posiłki i pomiary | Java 21, Spring Boot 4.2.1, Maven |
| [Baza danych](api/src/main/resources/db/migration/) | Przechowywanie danych i migracje | SQL, PostgreSQL 16, JDBC, Flyway |
| [Analityka](analytics/) | Analiza siły, kalorie z serii i wyszukiwanie produktów po kodzie | Python, FastAPI, NumPy, SciPy, [Open Food Facts](web/public/data/LICENSE.txt) |
| [Infrastruktura](ops/) | Uruchamianie usług, HTTPS i monitoring | Docker Compose, Nginx, Caddy, Prometheus, Grafana |
| [Testy](tests/) | Testy jednostkowe, integracyjne i przeglądarkowe | JUnit, Vitest, Node.js, unittest, Playwright |

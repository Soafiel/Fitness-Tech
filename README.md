# Fitness-Tech

Fitness-Tech to dziennik treningów siłowych i diety na komputer i telefon.

- **Trening** — plany i historia z filtrem rodzaju treningu (FBW, góra, dół, push, pull, nogi, inny), zapis serii i pomiar przerw.
- **Analiza siły** — szacowanie maksymalnego ciężaru na jedno powtórzenie (1RM), wykrywanie stagnacji i dobór obciążeń na podstawie wyników i zmęczenia.
- **Dieta** — skanowanie kodów kreskowych, własne przepisy i dzienny bilans kalorii, białka, tłuszczów i węglowodanów.
- **Aktywność** — [kroki](https://pubmed.ncbi.nlm.nih.gov/30654810/), cztery poziomy intensywności, podsumowanie z rekordami i tygodniowe wykresy. Odczyty z telefonu pozostają na urządzeniu.

Kalorie aktywne to szacunek ponad spoczynek. Dla [8 ćwiczeń](https://doi.org/10.1371/journal.pone.0181311) przybliżamy koszt serii według masy i 12–80% 1RM. W pozostałych przypadkach zakładamy 4 s na powtórzenie i [wartości MET](https://pacompendium.com/conditioning-exercise/) zależne od ruchu i intensywności. Dla każdego ćwiczenia, również własnego, aplikacja mnoży aktywne kcal serii przez `0,5 + ciężar / (ciężar + masa ciała)`. To przybliżenie bez walidacji pomiarowej. Przy ćwiczeniach z masą ciała ciężar oznacza masę ciała plus dodatkowe obciążenie. Każda sesja ma własne 1RM i zapisaną wagę, jeśli była dostępna. Czas poza seriami liczymy jako [stanie](https://pacompendium.com/inactivity/), [lekki ruch](https://pacompendium.com/occupation/) lub [wolny marsz](https://pacompendium.com/walking/).

## Wygląd aplikacji

Na ekranie **Dziś** widać plan, wykonane ćwiczenia, ciężary, powtórzenia, spalone kalorie, dietę i wodę. W zakładce **Postępy** można porównać wyniki siłowe i zmiany masy ciała na wykresach.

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

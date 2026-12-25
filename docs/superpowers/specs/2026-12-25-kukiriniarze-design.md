# Kukiriniarze

Pomysł Julka: zarabianie na potrącaniu ludzi na hulajnogach, sprzedaży hulajnóg na złomie i odwożeniu potrąconych na SOR.
Ton komiksowy: bez krwi, potrącony jęczy i przeżywa.

## Zasady

- Do 6 kukiriniarzy naraz przy prawej krawędzi tras ruchu, tylko na ulicach do 50 km/h. Znikają, gdy ruch jest wyłączony, na egzaminie i w rundzie Kameleona.
- Potrącić może tylko nasze auto. Lot liczy `bakeFlight`, ten sam co przy potrąconym graczu.
- Pakowanie pieszo pod `E` (albo `6`), auto najwyżej 25 m dalej. Miejsca: 2 osoby i 3 hulajnogi.
- SOR płaci od 600 zł, po 5 minutach 300 zł. Złom daje za hulajnogę 100–250 zł, mniej po mocnym uderzeniu.
- Potrącenie: 2 gwiazdki, 2500 zł, 6 punktów. Zatrzymanie zabiera ładunek.
- SOR-y: Borowska, Weigla, Fieldorfa, Kamieńskiego (`scripts/city/build-hospitals.mjs`).

## Podejścia

- **A, wybrane:** każdy gracz ma swoich kukiriniarzy, bez zmian w pokoju i na serwerze. Znajomi ich nie widzą.
- **B:** wspólni dla pokoju. Można by się o nich ścigać, ale dochodzi synchronizacja.

Ładunek żyje tylko do odświeżenia strony.

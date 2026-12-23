---
name: nowe-auto
description: Lista miejsc do uzupełnienia przy dodawaniu auta do gry albo zmianie jego modelu GLB, wymiarów w katalogu lub części nadwozia. Używaj przy każdym nowym aucie, także z konwertera Assetto Corsa.
---

# Nowe auto w grze

1. Przeczytaj `scripts/assetto/README.md`, sekcję „Dodanie auta do gry”. Tabele z plikami obowiązują każde auto, nie tylko z konwertera. Przejdź je wszystkie: większość braków nie daje błędu, tylko wartości zastępcze (np. kokpit E46 albo brak części nadwozia).
2. Uzupełnij też `SHAPES` w `src/utils/bodyClearance.ts`, którego w tamtej tabeli nie ma. To zmierzone na modelu najniższe punkty nadwozia i zderzaków. Zmierz je ponownie po każdej zmianie GLB, wymiarów w `CATALOG` lub części nadwozia.
3. Układ modelu: +Z przód, +X lewa strona, y = 0 na ziemi, metry. Wymiary modelu są równe wpisowi w `CATALOG`.
4. Nazwy materiałów mają znaczenie: `tire` tylko dla kół jezdnych, `glass` dla szyb, `interior` dla kabiny, `carpaint` dla lakieru. Żadna inna nazwa nie może zawierać `rim`, `wheel` ani `bolt`.
5. Wzór modelu budowanego z kodu: `scripts/build-range-rover-p38.mjs`.
6. Numerowane opcje (silniki, części, doloty) dopisuj tylko na końcu istniejących list.
7. Przy cudzym modelu sprawdź autora i zgodę, a potem dopisz go w głównym `README.md`.

Na koniec: `npm run build` i jedno sprawdzenie w grze: wygląd, jazda, światła w nocy, widok z kokpitu.

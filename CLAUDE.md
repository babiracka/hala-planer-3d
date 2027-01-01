# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hobbystyczna gra 3D dla znajomych. Repozytorium jest publiczne.

## Zasady pracy

- 80% efektu za ułamek kosztu: tanie przybliżenia zamiast pełnych symulacji.
- Minimum testów: `npm run build` i jedno krótkie sprawdzenie w grze. Nie dodawaj zestawu testów.
- Duże zmiany przez PR do `main`, drobne można wypchnąć prosto na `main`. Każdy push na `main` od razu trafia na stronę (Vercel).
- Vercel buduje tylko `main`. Podglądy z gałęzi są wyłączone, bo zjadały miesięczny kredyt (`vercel.json`).
- Zmianę widoczną dla gracza dopisz w kilku słowach, z datą, do `src/data/changelog.ts` (Ustawienia → Zmiany).
- Commity po angielsku: `feat:`, `fix:` itd. Komentarze w kodzie po angielsku, teksty w grze i opisy PR po polsku.

## Komendy

- `npm run build` to też jedyne sprawdzenie typów (`tsc && vite build`). Nie obejmuje `scripts/` ani `server/`.
- `npm run lint` (ESLint, `eslint.config.js`) pilnuje tylko błędów, nie stylu; nie jest częścią `build`. Ma kończyć się bez błędów, ostrzeżenia są dopuszczalne.
- Nie ma formattera, CI ani `npm test`. Serwer na VPS sam aktualizuje się z `main` (`server/update.sh`). Sprawdzenia uruchamia się pojedynczo, komenda jest na początku pliku: `scripts/check-*.ts`, `scripts/city/check-*.mjs`.
- `server/` to osobny pakiet, który importuje pliki gry z `src/`. Po zmianie importowanych plików: `cd server && npm run check` (wymaga `npm install` w obu katalogach).
- Skrypty w `scripts/city/` wymagają Node 22.18+.

## Zgodność zapisów i pokoju

- Zapisane listy tylko się wydłuża, nigdy nie przestawia ani nie wstawia w środek: `TUPLE_KEYS` (`src/utils/carTuning.ts`), `ObjectTuple` (`src/utils/layoutUrl.ts`), `PARTS` z opcjami i kolorami postaci (`src/character/look.ts`) oraz numerowane warianty części, silników, dolotów, lakierów i naklejek. Stare linki i zapisy przechowują same numery.
- Dane z linku, zapisu i sieci przechodzą przez `sanitizeTuning` i `sanitizeLayout`. Nowe pole trzeba dodać także tam.
- `ROOM_PROTO` (`src/utils/roomProtocol.ts`) podnieś po zmianie wiadomości lub formatu pozycji, której starszy serwer nie zrozumie, zasad wyścigów (`src/race/engine.ts`) i granic świata (`src/city/bounds.ts`). Dopisz wiersz do tabeli w `server/README.md`.
- Linki „Duch w linku” (`src/ghost/format.ts`) żyją bez końca: nagłówek tylko się wydłuża, a identyfikatorów miejsc (`src/ghost/places.ts`, w tym kolejności w `zones.json`) nie zmieniaj. Niezgodna zmiana wymaga nowej `VERSION` obok starej.
- Wpisy gry w `localStorage` zaczynają się od `planer_hali_` i same trafiają na konto gracza. Ustawienia komputera (grafika, dźwięk) dopisz do `OF_THIS_COMPUTER` w `src/account/account.ts`.
- `PEER_PREFIX` (`src/utils/multiplayer.ts`) podnieś po niezgodnej zmianie wiadomości między graczami.

## Świat i rysowanie

- 1 jednostka = 1 m. Osie hali są obrócone względem północy: współrzędne geograficzne przeliczaj przez `lonLatToHall` (`src/city/geo.ts`).
- Daleko od hali scena jest rysowana względem `renderOrigin`. Fizyka, sieć i zapisy zostają we współrzędnych świata. Kod, który wpisuje pozycje świata prosto do buforów lub uniformów, musi odjąć `renderOrigin` i wyrzucić stare dane po zmianie `renderOriginVersion()`.
- W `WORLD_AREAS` prostokąty mogą na siebie zachodzić; liczy się wcześniejszy wpis.
- Część plików z `src/` Node uruchamia bez kompilacji (m.in. `src/city/bounds.ts`, `tileFormat.ts`, `poznanSite.ts`, `src/race/engine.ts`). Tylko typy, które da się wymazać (bez `enum`), a importy względne z końcówką `.ts`.
- Modele z `scripts/build-*.mjs` poprawiaj w skrypcie, nie w pliku GLB.

## Dane i licencje

- Nie usuwaj podpisu „© OpenStreetMap contributors · GUGiK (geoportal.gov.pl)” z mapy, HUD i zdjęć.
- Nie commituj wejść map (`.osm.pbf`, `.v8`, wysokości z GUGiK, próbki zdjęć lotniczych) ani modów z Assetto Corsa (`.kn5`, `.acd`).

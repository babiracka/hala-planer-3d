---
name: kafle-mapy
description: Kolejność przebudowy danych mapy (kafle, kolory z lotu ptaka, ruch, tramwaje, latarnie, światła, ławki, stacje) i skrypty sprawdzające. Używaj przed uruchomieniem lub zmianą czegokolwiek w scripts/city albo danych w public/city.
---

# Przebudowa danych mapy

Komenda i wejścia każdego skryptu są na początku jego pliku. Przeczytaj nagłówek przed uruchomieniem. Potrzebny Node 22.18+.

## Zanim zaczniesz

- Wejść nie ma w repo: wyciąg OSM (`.osm.pbf`, potem `.v8`), wysokości z GUGiK (adres w `scripts/city/heights.mjs`), próbki zdjęć lotniczych. Zapytaj, czy ktoś już je ma, zanim pobierzesz je od nowa.
- Buduj do osobnego katalogu i podmieniaj tylko kafle, które naprawdę się zmieniły. Te same wejścia dają te same pliki, więc nieoczekiwane różnice oznaczają nowszy wyciąg OSM albo błąd.
- **Nowe kafle nie mają kolorów ze zdjęć.** Po skopiowaniu uruchom `aerial.mjs sample` dla zmienionych kafli, a potem `aerial.mjs apply`.

## Kolejność dla Wrocławia

1. `osm-extract.mjs`
2. `build-tiles.mjs`, potem `aerial.mjs sample` i `apply`, dalej `lift-redzin.mjs` (niweleta i rozstaw jezdni A8 na Moście Rędzińskim), `mend-tiles.mjs` (podnosi zapadliska między mostami i dopisuje drogi przejazdów podziemnych), `level-rails.mjs` (równa wiadukty kolejowe i robi przęsła nad ulicami), `grade-streets.mjs` (łagodzi teren pod zbyt stromymi ulicami), `close-gaps.mjs` (nasypy na krótkich odcinkach między wiaduktami i lista pojedynczych miejsc z poprawionymi wysokościami, `PLACES`) i na końcu `clear-streets.mjs` (cofa narożniki domów i usuwa drzewa z jezdni, dodaje bramy ulicom na nasypach i tym, które przechodzą przez dom na wylot; wnętrza bram robi gra, `src/city/passages.ts`)
   Potem dwa skrypty dla wszystkich regionów naraz: `smooth-decks.mjs` (zaokrągla załamania wiaduktów, mostów i najazdów, wyrównuje jezdnie leżące obok siebie; uruchamiaj raz na świeżych kaflach, bo każdy kolejny raz jeszcze trochę ścina garby) i `lay-lanes.mjs dls.v8 wlkp.v8` (układ pasów z OSM, płynne poszerzenia, rozjazdy i zjazdy; drugie uruchomienie nic nie zmienia). W kaflu zostają proste osie ulic, a kształt do rysowania jest osobno (`LaneShape` w `src/city/tileFormat.ts`, wstawia go `shapeLines`). Po zmianie osi lub szerokości ulic uruchom `lay-lanes.mjs` od nowa. Oba przesuwają też latarnie, znaki, ławki i światła, więc po przebudowie tych plików (kroki 4–6) uruchom `lay-lanes.mjs` jeszcze raz i powtórz sprawdzenia
3. `build-stops.mjs`, `build-traffic.mjs`, `build-transit.mjs`, `build-gps.mjs` (ulice dla GPS; potem `scripts/check-gps.ts`)
4. `build-lamps.mjs`, `lift-redzin.mjs --lamps` (latarnie na Moście Rędzińskim), potem `check-lamps.mjs`
5. `build-signals.mjs`, potem `check-signals.mjs`
6. `build-furniture.mjs`, potem `check-lamps.mjs furniture-city.bin`; po nim `build-signs.mjs` (znaki D-6 przy pasach, czyta tylko gotowe dane) i `check-lamps.mjs signs-city.bin`
7. `build-stations.mjs`, potem `check-stations.mjs wroclaw.v8`
8. `build-fuel.mjs` (stacje benzynowe; czyta też kafle Poznania i trasy, więc uruchom go również po ich zmianie), a zaraz po nim `build-canopies.mjs` (obrysy wiat nad dystrybutorami, bez żadnych wejść)
9. `build-ditches.mjs` (rowy przy drogach w Wrocławiu, Poznaniu i na obu trasach; na końcu, bo omija wszystko, co stoi przy drodze; `--region trasa-sowie` robi tylko jeden region, a resztę pliku zostawia)
10. `build-scrap.mjs` (skupy złomu; pyta OSM przez Overpass, a miejsca sprawdza na gotowych kaflach)
11. `build-greenery.py` (drzewa, pola i łąki z satelity do `public/green`, kwadraty po 2 km dla wszystkich regionów naraz; wejścia czyta sam z otwartych zbiorów na AWS). Uruchom tylko wtedy, gdy przybyło kafli: gotowe kwadraty pomija, więc przy nowych kaflach w istniejącym kwadracie najpierw usuń jego plik. Omijanie ulic i domów robi gra (`src/city/plants/planting.ts`), dlatego poprawki dróg nie wymagają przebudowy.
12. `build-trails.ts` (trasy terenowe do `src/offroad/trails.json`; czyta gotowe kafle Wrocławia, `sowie` i `trasa-sowie`, a w ziemię wydeptuje je gra, `src/offroad/trailGround.ts`). Uruchom po zmianie kafli, przez które biegnie trasa. W raporcie na końcu wiersza mają być same zera. Identyfikatorów tras nie zmieniaj: są w zapisanych rekordach.
13. Rzeźba terenu: `relief-ground.ts`, potem `build-relief.py` (gęstsza siatka 2,5 m w `public/relief`, kwadraty po 2 km; tylko tam, gdzie siatka 20 m z kafli gubi brzegi, wały i skarpy). Uruchom po każdej zmianie wysokości, ulic, wody lub landmarków w kaflach, a na końcu `check-relief.ts`. Główne ulice, tory, rowy i trasy zostają na wysokościach z kafli; latarnie, ławki i znaki skrypt przesuwa sam. Chodniki i małe ulice na nasypach kładzie na gruncie gra (`src/city/relief.ts`). Po ponownym `build-lamps.mjs`, `build-furniture.mjs` lub `build-signs.mjs` usuń najpierw `public/relief`, bo nowe słupki stoją znów na siatce 20 m. W `sowie` pomija kafle przy drogach, bo mają własną siatkę 5 m.

Późniejsze kroki czytają gotowe wyniki wcześniejszych. Po zmianie kafli przejdź więc wszystkie następne, nie tylko pierwszy.

## Bez wejść (OSM, GUGiK)

- Część detali powstaje w grze z samych kafli, bez skryptów: kominy, lukarny i reszta na dachach (`src/city/roofs.ts`), sieć trakcyjna tramwajów (`catenary.ts`), drzewa na podwórkach tam, gdzie brakuje danych z satelity (`gardens.ts`), oznakowanie poziome i studzienki (`markings.ts`; pasy, którymi jadą auta, liczy `lane-place.mjs`).
- Drobne błędy wysokości można poprawić na gotowych kaflach: `mend-tiles.mjs`, tory `level-rails.mjs`, zbyt strome ulice `grade-streets.mjs`, zapadnięte krawędzie jezdni między wiaduktami `close-gaps.mjs`, a domy i drzewa na jezdni `clear-streets.mjs` (każdy region osobno; drugie uruchomienie nic nie zmienia), potem `build-traffic.mjs` i `build-transit.mjs` (te dwa, tak jak `build-gps.mjs`, czytają tylko kafle).
- Tuneli drogowych nie ma w kaflach. Ich osie, wysokości i przykryte odcinki są w `src/city/underpass.ts`; nowy tunel dopisz tam razem z drogą w `UNDERPASS_ROADS`.

## Inne regiony

- `build-tiles.mjs --region poznan`, `trasa`, `trasa-sowie`, `krzywa` lub `trasa-krzywa`: opis w `scripts/city/regions.mjs`. Trasa wymaga gotowych kafli obu regionów, które łączy, i otwiera ich brzegowe kafle po drodze (zmienia ich `index.json`). Przebieg nowej trasy wyznacza `route-line.mjs`.
- Po zbudowaniu trasy uruchom `lift-route.mjs` (podnosi autostradę nad drogami, które mają pod nią przechodzić; model wysokości jest starszy niż część S5), a potem `mend-tiles.mjs public/city/trasa` i `mend-tiles.mjs public/city/poznan`; po `trasa-sowie` i `trasa-krzywa` samo `mend-tiles.mjs` dla katalogu tej trasy. Dalej dla każdego z tych katalogów `level-rails.mjs`, `grade-streets.mjs`, `close-gaps.mjs` i `clear-streets.mjs`. `mend-tiles.mjs` uruchamiaj raz na świeżych kaflach.
- Miasto Poznań: `--region poznan-miasto` (granice administracyjne; kafle `poznan`, `gokart` i `trasa` zostają, a ich brzegowe kafle tylko się otwierają). Dalej jak Wrocław: `mend-tiles`, `level-rails`, `grade-streets`, `close-gaps`, `clear-streets`, raz `smooth-decks.mjs --only=poznan-miasto,gokart`, `lay-lanes.mjs <poznan.v8> --only=poznan-miasto,gokart`, kolory `aerial.mjs satellite` i `build-greenery.py`.
- Dane Poznania robią te same skrypty co Wrocławia, w tej samej kolejności, z dopisanym `poznan` i wyciągiem `poznan.v8`: `build-stops`, `build-stations`, `build-traffic`, `build-gps`, `build-transit`, `build-lamps`, `build-signals`, `build-furniture`, `build-signs`, `build-fuel` (potem `build-canopies`), `build-police`, znowu `lay-lanes` (odsuwa nowe słupki z pasów), a na końcu `build-ditches.mjs --region poznan-miasto` i `--region gokart`. Wybór miasta i nazwy plików są w `which-city.mjs`. Przystanki, stacje i komisariaty dopisują się do wspólnych list, reszta trafia do plików `*-poznan`; gra wczytuje je po wrocławskich, bo miejsce linii i trasy jest częścią numerów pojazdów. `build-fuel` i `build-police` z `poznan` tylko dopisują: żeby policzyć je od nowa, najpierw usuń wiersze Poznania.
- Sprawdzenie Poznania: `check-lamps.mjs` z `lamps-`, `furniture-` i `signs-poznan.bin` oraz `check-signals.mjs poznan`. Zostały dwa znane drobiazgi: słupek świateł 25 cm od jezdni (-154815, 17537) i latarnia przy torze jazdy aut (-148969, 23785). Dachy nie mają jeszcze kolorów ze zdjęć. Poza tym `build-roundabouts.mjs` i `build-districts.mjs poznan <poznan.v8>`.
- Luka w samych kaflach Wrocławia (np. Wschodnia Obwodnica): `--region obwodnica` buduje brakujące kafle do osobnego katalogu, tam przechodzą przez `mend-tiles`, `level-rails`, `grade-streets` i `clear-streets`, a `join-tiles.mjs` dołącza je do `public/city`. Potem `aerial.mjs apply`, ruch i GPS. Przed ponowną budową cofnij `public/city` w gicie. Na obwodnicy nie ma jeszcze latarni, rowów ani stacji benzynowych.
- Bielany Wrocławskie: `--region bielany`, dalej jak obwodnica (kolory: `aerial.mjs satellite`). Kafle trasy na Góry Sowie z tego obszaru leżą teraz w `public/city`, bo ruch i GPS czytają tylko Wrocław. Latarnie, światła, ławki, znaki, przystanki i stacje licz skryptami dla całego miasta, a zaraz po każdym uruchom `splice-area.mjs <plik> bielany`: zostawia nowe tylko w tym obszarze. Rowy: `build-ditches.mjs --region bielany`. Kolory dachów: `aerial.mjs sample … --wroclaw 2022` (północ) i `--wroclaw 2020` (reszta), potem `apply … --roofs`; grunt zostaje z satelity. Budynki nowsze niż zdjęcie dostają kolor gruntu: duże porównaj z satelitą i wyczyść ich próbki.
- Po zmianie `src/city/poznanSite.ts` trzeba przebudować `public/city/poznan`, po zmianie `src/city/krzywaSite.ts`: `public/city/krzywa`, a potem `trasa-krzywa`.
- Góry Sowie: `build-region.mjs` (drogi: `MOUNTAIN_ROADS` w `mountain-road.mjs`, odcinki rajdowe: `STAGES`), a widok gór w oddali `far-terrain.mjs`. Po zbudowaniu regionu uruchom `fill-mouths.mjs` (zasypuje rowy u wylotu bocznych ulic). Po zmianie dróg przebuduj też `trasa-sowie`.
- Gdy Geofabrik lub GUGiK nie odpowiada: wyciąg jest też na download.openstreetmap.fr, a wysokości GUGiK robi z kafli Mapterhorn `heights-mapterhorn.py`.
- Kolory `sowie` i `trasa-sowie` są z satelity Sentinel-2 (30.06.2025, `aerial.mjs satellite`), bo GUGiK nie odpowiadał: same pola, łąki i lasy, bez dachów. Gdy GUGiK działa, zrób `aerial.mjs sample` i `apply` dla tych katalogów. `trasa`, `krzywa` i `trasa-krzywa` nie mają kolorów wcale.
- Ruch na A4 to osobna pętla od Bielan do zjazdu Krzywa: `build-traffic-a4.mjs` (`public/traffic-a4.bin`). Uruchom go po zmianie kafli `trasa-krzywa`, `krzywa` albo Bielan. Nie dopisuj jej do `traffic-city.bin`: miejsce trasy w pliku jest częścią numerów aut.
- Przy `krzywa` i `trasa-krzywa` nie ma jeszcze rowów (`build-ditches.mjs`). Gdy `overpass-api.de` jest niedostępny, stacje paliw pobierz z `overpass.private.coffee`, po kilka prostokątów naraz.
- Zmiana granic w `src/city/bounds.ts` wymaga podniesienia `ROOM_PROTO` (zasada w `CLAUDE.md`).

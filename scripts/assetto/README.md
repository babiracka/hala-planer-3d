# Konwerter aut z Assetto Corsa

Robi z moda lekkie auto do gry: plik GLB, plik JSON z danymi i raport po polsku. Działa lokalnie, na folderze z Twojego dysku.

> Sprawdzony na jednym prawdziwym modzie (Honda NSX, 134 MB → 1,1 MB) i na sztucznym z `make-test-mod.mjs`. Prawdziwego zabezpieczonego `.kn5` jeszcze nie widział.

## Uruchomienie

1. Raz: `npm install` (potrzebny Node 20.9 lub nowszy).
2. Konwersja:

```bash
node scripts/assetto/convert.mjs ~/Downloads/moje_auto scripts/assetto/out
```

3. Przeczytaj w raporcie część „Do sprawdzenia”.

Folder moda to ten, w którym leży plik `.kn5` auta (może być też folder wyżej, jeśli jest w nim jedno auto). Archiwum `.zip` / `.7z` trzeba najpierw rozpakować. Katalog `scripts/assetto/out` i pliki `.kn5` są w `.gitignore`: **nie commituj modów ani wyników**, dopóki nie ma zgody autora.

### Opcje

| Opcja | Znaczenie |
|---|---|
| `--id nazwa` | nazwa plików i auta, np. `nissan_s14` |
| `--trojkaty 120000` | limit trójkątów |
| `--tekstura 1024` | najdłuższy bok tekstury (wnętrze dostaje połowę) |
| `--cel-mb 5` | docelowy rozmiar GLB, tekstury zmniejszają się same |
| `--poprawki plik.json` | ręczne poprawki rozpoznanych części |
| `--kokpit folder` | wnętrze z innej wersji tego samego auta, np. gdy mod ma kierownicę po prawej, a druga wersja po lewej |
| `--obrot 180` | przód jest z tyłu |
| `--skala 0.01` | auto ma zły rozmiar |
| `--lustro` | napisy na aucie są odwrócone |

### Poprawki

Gdy raport pokazuje, że coś jest źle rozpoznane, wpisz nazwę materiału albo węzła z moda i kategorię. `*` oznacza dowolny tekst, węzeł obejmuje wszystko, co jest pod nim, i ma pierwszeństwo przed materiałem.

```json
{
  "materials": { "Material_12": "lakier", "chrome*": "inne" },
  "nodes": { "g_front_lamp": "klosz_przod", "Spoiler_B": "pomin" }
}
```

Kategorie: `lakier`, `szyba`, `opona`, `felga`, `tarcza`, `zacisk`, `zawieszenie`, `lampa_biala`, `lampa_czerwona`, `lampa_pomaranczowa`, `klosz_przod`, `klosz_tyl`, `lusterko`, `kierownica`, `wnetrze`, `inne`, `pomin`.

Gdy mod nie ma otwartego folderu `data/`, znane dane fabryczne wpisz w części `dane`. Narzędzie użyje ich tylko tam, gdzie mod nic nie podaje, i oznaczy w raporcie jako „SPOZA MODA”.

```json
{
  "dane": { "naped": "RWD", "predkoscMaxKmh": 270, "przelozenia": [3.071, 1.727, 1.23, 0.967, 0.771], "przekladnieGlowna": 4.062, "rozstawOsiM": 2.53 }
}
```

Dozwolone też: `masaKg`, `mocKM`, `obrotyLimit`, `obrotyJalowe`, `skretKolStopnie`, `opona_przod`, `opona_tyl`.

## Auta do jeżdżenia z paczki 2real

```bash
node scripts/assetto/pack-cars.mjs <rozpakowana paczka>/apps/lua/TrafficTool/data
```

Robi naraz 24 auta: modele w `public/models/pack` i dane w `src/data/packCars.ts`, z których gra sama wypełnia wszystkie tabele. Lista aut jest na górze skryptu (`CARS`). Po nazwach na końcu polecenia przerobi tylko wybrane.

Kierownicę skrypt wycina z wnętrza po kształcie. Auta bez wnętrza (Golf, Smart, Panamera, 911 Targa, Model Y) i Ducato dostają kokpit E46.

## Auta do jeżdżenia z pojedynczych modów

```bash
node scripts/assetto/mod-cars.mjs <folder z rozpakowanymi modami> [auto ...]
```

Robi auta z grupy „Klasyki i sportowe”: modele w `public/models/mods` i dane w `src/data/modCars.ts`, które trafiają do tych samych tabel co paczka 2real. Nowe auto to jeden wpis w `CARS` na górze skryptu: folder moda, dane fabryczne i ewentualne poprawki (`fix` jak w `--poprawki`, `lights` dla źle znalezionych lamp). Gdy lampy i listwy są tylko narysowane na teksturze lakieru, dodaj `drawn: true`. Model bez własnej kabiny i kierownicy dostaje `noCabin: true`, wtedy gra pożycza kokpit E46.

Zwykły model GLB (np. ze Sketchfaba, bez kompresji) najpierw zamień na folder moda:

```bash
node scripts/assetto/glb-to-mod.mjs <model.glb> <folder moda> [kola.json]
```

W `kola.json` wskaż węzły kół (`LF`, `RF`, `LR`, `RR`) i to, co pominąć (`skip`), np. podłoże albo drugą warstwę lakieru.

## Czego narzędzie nie robi

- **Nie obchodzi zabezpieczeń.** Zabezpieczony `.kn5` odrzuca z komunikatem, a `data.acd` tylko wykrywa. Bez otwartego folderu `data/` bierze moc, masę i prędkość z `ui/ui_car.json`, a resztę domyślnie. Raport to zaznacza.
- **Nie przenosi półprzezroczystych naklejek.** Gra rysuje jako przezroczyste tylko szyby, więc naklejka byłaby pełną płytą.
- **Nie przenosi malowania.** Gra sama maluje materiał `carpaint` na wybrany kolor.
- Z animacji czyta tylko podnoszone lampy (`lights.ksanim`): kąt i oś trafiają do JSON jako `popup` dla `GLB_CAR_CONFIGS`. Innych animacji nie przenosi.
- Nie przenosi dźwięków, map wypukłości ani osobnych skórek.

## Dodanie auta do gry

Najpierw sprawdź w raporcie autora i licencję: repozytorium jest publiczne.

1. Skopiuj GLB do `public/models/`.
2. Uzupełnij pliki z tabeli. Gotowe liczby są w pliku JSON w polu `propozycja`, pod tymi samymi nazwami tabel.
3. Sprawdź `npm run build`, a potem auto w grze: wygląd, jazda, światła w nocy, widok z kokpitu.

### Bez tego projekt się nie zbuduje

| Plik | Co dodać |
|---|---|
| `src/types.ts` | nazwę w `ObjectKind` i wpis w `CATALOG` (wymiary z JSON: gra dopasowuje do nich model) |
| `src/utils/driftPhysics.ts` | `CAR_DRIFT_SPECS` |

### Bez tego auta nie widać albo nie da się go wstawić

| Plik | Co dodać |
|---|---|
| `src/components/objects/GlbCarModel.tsx` | `GLB_CAR_CONFIGS`; nazwę na liście `preloadModel` tylko wtedy, gdy auto stoi w hali od początku |
| `src/components/ui/Sidebar.tsx` | nazwę na liście aut |
| `src/data/initialLayout.ts` | miejsce auta w hali (tylko jeśli ma stać od początku) |

### Bez tego działa, ale z wartościami zastępczymi

| Plik | Co dodać | Skąd |
|---|---|---|
| `src/utils/engineModel.ts` | `ENGINE_SPECS`: `{ ...BASE, name, ... }` | JSON; brzmienie dobrać ręcznie |
| `src/utils/engineSwaps.ts` | `ENGINE_OPTIONS`, pierwszy wpis to silnik fabryczny | ręcznie, moc z JSON |
| `src/utils/intakes.ts` | `FACTORY_TURBO` albo warunek dla diesla w `factoryAir` | tylko auta z turbo lub dieslem |
| `src/utils/carTuning.ts` | `STOCK_TIRES` i `STOCK_POWER_HP` | JSON |
| `src/fuel/tanks.ts` | `REAL_TANK_L`: prawdziwa pojemność baku w litrach (gra dzieli ją na pół; bez wpisu 50 l) | ręcznie |
| `src/utils/wheelFitment.ts` | `STOCK_RIMS` i `ARCHES` | ręcznie |
| `src/utils/turningPath.ts` | `CAR_TURN_RADIUS` | JSON |
| `src/utils/carLights.ts` | `CAR_LIGHTS` (`material` zapisać jako wyrażenie regularne, bez cudzysłowu) | JSON, sprawdzić w nocy |
| `src/utils/carSeats.ts` | `CARS` | JSON (`CARS_carSeats`), tylko kierowca i w przybliżeniu; tylną kanapę dodać ręcznie |
| `src/utils/exhaustTips.ts` | `EXHAUST_TIPS` | JSON, jeśli wydech dał się rozpoznać |
| `src/utils/cockpitSpecs.ts` | opis kokpitu i wpis w `SPECS` (bez niego jest kokpit E46) | ręcznie; w `shell` użyć `trim: /^interior/i` |
| `src/utils/bodyKit.ts` | `BODY_KIT_MOUNTS` (bez niego nie ma części nadwozia) | ręcznie |

Opcjonalnie: `TOW_HOOKS` w `src/utils/trailer.ts` (auto z hakiem) i `UNSUPPORTED` / `VISIBLE_CALIPERS` w `src/utils/carStyle.ts`.

`src/utils/carDamageParts.ts` nie ma wpisów dla poszczególnych aut. Gdy drzwi albo klapa odcinają się w złym miejscu, ustaw `doorTop` lub `tailgate` w `GLB_CAR_CONFIGS`.

## Auta do ruchu ulicznego

Paczki TrafficTool (foldery `traffic_*`) mają osobny skrypt. Robi jeden plik ze wszystkimi autami z listy `CARS` w skrypcie:

```bash
node scripts/assetto/traffic.mjs <rozpakowana paczka>/apps/lua/TrafficTool/data
```

Zapisuje `public/models/traffic-cars.bin` i `src/traffic/trafficFleet.ts` (wymiary). Nowe auto: dopisz je w `CARS` i uruchom skrypt. Szerokość jest liczona poniżej lusterek; gdy wyjdzie zła, podaj `width`.

Auta, które są już w grze do jeżdżenia, trafiają do ruchu drugim skryptem, który dopisuje ich odchudzone modele na koniec tego samego pliku (po `traffic.mjs` trzeba go puścić jeszcze raz):

```bash
node scripts/build-traffic-cars.mjs             # wszystkie, ok. minuty
node scripts/build-traffic-cars.mjs vw_golf_4   # tylko wybrane
```

Jak często auto jeździ, mówi `src/traffic/popularity.ts` (tysiące sztuk w Polsce według CEPiK). Numer auta to jego miejsce na liście: używają go `src/economy/theft.ts`, `src/city/parking.ts`, `src/chameleon/rules.ts` i `src/police/units.ts`, więc nowe dopisuj tylko na końcu `CARS` w `build-traffic-cars.mjs`.

## Skąd liczby

- Wymiary, koła, kierownica, lampy i wydech są zmierzone na gotowym modelu. Układ: +Z przód, +X lewa strona, y = 0 na ziemi, metry.
- `zModa` w JSON to dane z moda w prawdziwych jednostkach, `skadDane` mówi, z którego pliku. `krzywaMomentu` ma doliczone turbo.
- `propozycja.CAR_DRIFT_SPECS` nie jest kopią danych z moda. Jazda w grze jest zręcznościowa, więc moc na tonę trafia na linię poprowadzoną przez auta, które już są w grze. Przyczepność, hamulce i skręt są typowe dla gry.

## Sprawdzenie narzędzia

```bash
node scripts/assetto/check.mjs
```

Tworzy sztuczny mod, konwertuje go, szuka kół kodem gry (`wheelRig.ts`) i podaje czytnikowi 300 uszkodzonych plików.

## Źródła

- Układ pliku `.kn5`: na podstawie źródeł [AcTools](https://github.com/gro-ove/actools) (MS-PL). Czytnik jest napisany od nowa, bez ich kodu.
- Dekodowanie BC1-BC5 i BC7: przeniesione z [bcdec](https://github.com/iOrange/bcdec) (MIT / Unlicense).
- Zależności tylko dla skryptów (dev): `sharp` (Apache-2.0), `draco3d` (Apache-2.0), `meshoptimizer` (MIT).

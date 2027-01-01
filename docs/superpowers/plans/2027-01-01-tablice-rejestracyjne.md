# Tablice rejestracyjne: plan wdrożenia

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Każde auto w grze ma polskie tablice: gracze z regionu hali albo własne, reszta losowe.

**Architecture:** Numer to czysta funkcja `id` auta, chyba że auto ma zapisane pole `plate`. Położenie tablic leży w tabeli, którą
pisze skrypt uruchamiany w przeglądarce na prawdziwych modelach gry, a poprawki ręczne w osobnym pliku. Auta graczy dostają dwie siatki
z teksturą swojego numeru; ruch, parkingi i komis używają instancji i wspólnego atlasu z pulą gotowych numerów.

**Tech Stack:** TypeScript, React, three.js / @react-three/fiber, Playwright (tylko skrypt), Node 22.18+.

**Spec:** `docs/superpowers/specs/2027-01-01-tablice-rejestracyjne-design.md`

## Global Constraints

- Gałąź `feat/tablice` od `origin/main`, worktree `X:\hala\tablice`. Nie ruszać `X:\hala\hala-planer-3d` (`fix/raw-mouse`), `X:\hala\urzedy` ani `X:\hala\komisariaty`.
- Commity i komentarze w kodzie po angielsku, teksty w grze i opis PR po polsku.
- CLAUDE.md: bez zestawu testów. Jedno krótkie `scripts/check-plates.ts` na zasady numerów, reszta to `npm run build`, `npm run lint` i próba w grze.
- Duża tablica 520 × 114 mm, mała 305 × 114 mm. Auto z choć jednym małym miejscem ma obie małe.
- `ROOM_PROTO` i `PEER_PREFIX` bez zmian. Listy zapisu tylko się wydłuża.
- `src/plates/plates.ts` bez Reacta i three.js, importy względne z `.ts`, żeby Node uruchomił go bez kompilacji.
- Indywidualny: litera województwa, cyfra, 3–5 znaków A–Z/0–9 bez Q; cyfry tylko na końcu, najwyżej dwie. Na małej dokładnie 3 znaki.

## Review Focus

1. Zapisany duży numer na aucie, które po zmianie tabeli ma małą tablicę: numer ma się zmieścić (węższe litery), nie zniknąć. → Task 4
2. Zderzak z warsztatu wystaje przed fabryczny: tablica leży na nim albo znika, nigdy pod nim. → Task 4
3. Pole `plate` ze śmieciem z linku lub sieci (liczba, 10 000 znaków, HTML): odrzucone, auto ma numer domyślny. → Task 1
4. Gracz przebrany w „Kameleonie” ma tablice jak ruch wokół. → Task 5
5. Szybka zmiana wielu aut (wczytanie innej hali): tekstury numerów są zwalniane. → Task 4

## Pliki

| Plik | Za co odpowiada |
|---|---|
| `src/plates/plates.ts` | numery: region, domyślny, uliczny, indywidualny |
| `src/plates/region.ts` | położenie hali → wyróżnik (korzysta z `discovery/areas.ts`) |
| `src/plates/spots.ts` | typy i dostęp do tabeli: `spotOf`, `isSmallPlate`, `trafficSpot` |
| `src/plates/spots.json` | wynik skryptu; nie edytować |
| `src/plates/spotFixes.json` | ręczne poprawki, wygrywają z wynikiem skryptu |
| `src/plates/drawPlate.ts` | obraz tablicy na canvas, tekstury i atlas |
| `src/components/objects/PlateRig.ts` | dwie tablice auta gracza, uszkodzenia i zderzaki |
| `src/plates/streetPlates.ts` | siatki instancji dla ruchu, parkingów i komisu |
| `scripts/plates/` | strona i skrypt Playwright: pomiar i zdjęcia |

---

### Task 1: Numery i zapis

**Files:**
- Create: `src/plates/plates.ts`, `src/plates/region.ts`, `src/plates/spots.ts`, `src/plates/spots.json` (`{}`), `src/plates/spotFixes.json` (`{}`), `scripts/check-plates.ts`
- Modify: `src/types.ts` (`SceneObject`), `src/utils/sanitizeLayout.ts` (czyszczenie i porównanie), `src/utils/layoutUrl.ts` (`ObjectTuple`, zapis, odczyt), `src/App.tsx` (kopiowanie i zakup aut)

**Interfaces (Produces):**

```ts
// plates.ts
export function plateOf(car: SceneObject): string;
export function checkCustomPlate(text: string, kind: ObjectKind): { plate: string } | { error: string };
export function sanitizePlate(v: unknown): string | undefined;          // custom or regional shape, else undefined
export function regionalPlate(region: string, key: string, small: boolean): string;
export const STREET_POOL = 256;
export function streetIndex(key: string | number): number;              // 0..STREET_POOL-1
export function streetPlate(index: number, small: boolean): string;
// region.ts
export function regionAt(x: number, z: number): string;                 // 'DW' | 'DWR' | 'DTR' | 'DSR' | 'PO'
export function homeRegion(): string;                                   // the one place that knows where the hall is
// spots.ts
export interface PlateSpot { y: number; z: number; tilt: number; x?: number } // metres, car space; tilt in rad, top backwards > 0
export interface PlateSpots { small: boolean; front: PlateSpot | null; rear: PlateSpot | null }
export function spotOf(kind: ObjectKind): PlateSpots | null;
export function isSmallPlate(kind: ObjectKind): boolean;
```

- [ ] **Step 1:** `scripts/check-plates.ts` na wzór `scripts/check-rent.ts`, z tymi sprawdzeniami:

```ts
const na = { id: 'halina-car-mx5-na', kind: 'mazda_mx5_na' } as SceneObject;
const nb = { id: 'mazda_mx5_nb-1767300000000', kind: 'mazda_mx5_nb' } as SceneObject;
assert.equal(plateOf(na), 'DW 7LL88');
assert.equal(plateOf(nb), plateOf({ ...nb }));
assert.match(regionalPlate('DWR', 'a', false), /^DWR [0-9A-Z]{4,5}$/);
assert.match(regionalPlate('DWR', 'a', true), /^D [0-9A-Z]{3}$/);
assert.equal(plateOf({ ...nb, plate: 'D0 HALIN' }), 'D0 HALIN');
assert.deepEqual(checkCustomPlate(' d0halin ', 'mazda_mx5_nb'), { plate: 'D0 HALIN' });
for (const bad of ['D0 HALINA', 'D0 HA', 'DD HAL', 'D0 1AB', 'D0 A123', 'D0 QAZ', 'D0 ŻÓŁ', '']) assert.ok('error' in checkCustomPlate(bad, 'mazda_mx5_nb'), bad);
for (const junk of [7, null, '<b>', 'A'.repeat(10000)]) assert.equal(sanitizePlate(junk), undefined);
assert.equal(streetPlate(3, false), streetPlate(3, false));
assert.ok(streetIndex('x') >= 0 && streetIndex('x') < STREET_POOL);
```

- [ ] **Step 2:** `node --experimental-strip-types scripts/check-plates.ts` → błąd, brak modułu.
- [ ] **Step 3:** Zaimplementować `plates.ts` i `spots.ts`. Znaki numerów domyślnych bez `B D I O Z`. Pula uliczna: 70% `DW`/`DWR`, 20% inne dolnośląskie,
  10% reszta Polski. `plateOf`: zapisane `plate`, potem wyjątek dla `halina-car-mx5-na`, potem auto kradzione (`stolenKey`) → `streetPlate(streetIndex(key))`,
  na końcu `regionalPlate('DWR', id, …)`. Jeśli import czegoś z Reactem psuje Node, przenieść potrzebną stałą, nie dodawać zależności.
- [ ] **Step 4:** Uruchomić sprawdzenie → wszystkie przechodzą.
- [ ] **Step 5:** `region.ts`: `areaAt(x, z)?.id` → `wroclaw/hala` i brak obszaru `DWR`; pozostałe `wroclaw/` `DW`; `okolice/oborniki-slaskie` i `okolice/wisznia-mala` `DTR`;
  `okolice/miekinia` `DSR`; inne `okolice/` `DWR`; `poznan/` `PO`. `homeRegion()` liczy z punktu hali (0, 0).
- [ ] **Step 6:** `SceneObject.plate?: string` z komentarzem; `sanitizePlate` tylko dla aut w `sanitizeLayout.ts` i porównanie `a.plate === b.plate`;
  w `ObjectTuple` indeks 26, po dwóch miejscach zostawionych dla PR #223 (`null`, `null`), z komentarzem dlaczego.
- [ ] **Step 7:** Duplikat i wklejenie auta w `App.tsx` usuwają `plate`. Zakup nowego auta i zakup w komisie ustawiają `plate` tylko, gdy `homeRegion() !== 'DWR'`.
- [ ] **Step 8:** `npm run build`, `npm run lint`, `cd server && npm run check` → bez błędów.
- [ ] **Step 9:** Commit `feat: number plates as data: default, street and custom numbers`. Wysłać sesji „Urzędy komunikacji” nazwę gałęzi i commit.

### Task 2: Pomiar miejsc na tablice

**Files:**
- Create: `scripts/plates/index.html`, `scripts/plates/main.tsx`, `scripts/plates/run.cjs`
- Modify: `src/components/objects/GlbCarModel.tsx` (eksport skanu dla skryptu, pominięcie wtopionych tablic), `src/plates/spots.json`, `src/plates/spotFixes.json`

**Interfaces:** Consumes `PlateSpots`, `BodyScan.cast`, `loadTrafficPack`. Produces `spots.json`: `{ cars: Record<ObjectKind, PlateSpots>, traffic: PlateSpots[] }`
(kolejność `FLEET`) i `trafficSpot(model: number): PlateSpots | null` w `spots.ts`.

- [ ] **Step 1:** Przy budowie szablonu pominąć siatki, których materiał lub nazwa pasuje do `/^(bmw_)?licplate|^plate_(white|blue)$|^licenseplates$/i`.
  Nie łapać `floor_plate` gokartów.
- [ ] **Step 2:** Strona i `run.cjs` na wzór `scripts/catalog-thumbs`. Dwa polecenia: `run.cjs measure` pisze `spots.json`, `run.cjs shots [kind...]` robi zdjęcia
  przodu i tyłu, po 12 aut na arkusz, do katalogu poza repozytorium.
- [ ] **Step 3:** Pomiar na osi auta, rzut promieni siatką co 2 cm od y = 0,2 m do 1,2 m. Kandydat to prostokąt tablicy, pod którym głębokość różni się
  od płaszczyzny najwyżej o 2 cm i nie ma szyby. Z tyłu wygrywa wnęka (otoczenie wystaje), potem najbliżej 0,55–0,95 m; z przodu najniższy płaski pas zderzaka
  powyżej prześwitu. Nie mieści się 520 mm, a mieści 305 mm: `small`. Nic nie pasuje: `null` i nazwa na liście do poprawki.
  Tablica leży 6 mm przed najbardziej wystającym punktem pod nią.
- [ ] **Step 4:** Uruchomić `measure` dla wszystkich aut z `CATALOG` (bez gokartów) i całego `FLEET`. Oczekiwane: wpis dla każdego auta, lista `null` na ekranie.
- [ ] **Step 5:** `npm run build`, commit `feat: measure where number plates go on every car`.

### Task 3: Obraz tablicy

**Files:** Create: `src/plates/drawPlate.ts`

**Interfaces (Produces):**

```ts
export const PLATE_H = 0.114; export const PLATE_W = 0.52; export const PLATE_W_SMALL = 0.305;
export function acquirePlateMaterial(text: string, small: boolean, env: THREE.Texture | null): THREE.MeshStandardMaterial;
export function releasePlateMaterial(text: string, small: boolean): void;
export function streetAtlas(small: boolean): { map: THREE.CanvasTexture; uv(index: number): [u: number, v: number]; size: [number, number] };
```

- [ ] **Step 1:** Biała tablica, czarna ramka, niebieski pas z gwiazdkami i „PL”, czarne litery wąskim krojem. Pojedyncza 512 × 112 px (mała 300 × 112),
  w atlasie 256 × 64. Za długi napis zwęża się jak w `fitText`. Liczenie użytkowników i zwalnianie jak w `windowDecals.ts`.
- [ ] **Step 2:** Obejrzeć na stronie skryptu `DWR 4K71`, `D0 HALIN`, `D 4K7`, `DW 7LL88`: litery nie dotykają ramki.
- [ ] **Step 3:** Commit `feat: draw Polish number plates`.

### Task 4: Tablice na autach graczy

**Files:**
- Create: `src/components/objects/PlateRig.ts`
- Modify: `GlbCarModel.tsx`, `CarModel.tsx`, `SceneObjects.tsx`, `GhostRunner.tsx`, `Racers.tsx`, `MechanicWorld.tsx`, `BarnWorld.tsx`, `CarryTool.tsx`

**Interfaces:** Consumes Task 1–3. Produces `class PlateRig implements DamageAttachment { update(kind, plate: string, tuning): boolean; syncDamage(...); dispose() }`
i nieobowiązkowy prop `plate?: string` w `CarModel` i `GlbCarMesh`; bez niego auto ma `streetPlate(streetIndex(kind))`.

- [ ] **Step 1:** `PlateRig` dodany do `rig.attachments`. Siatki z `matrixAutoUpdate = false`, bez cienia, ukryte powyżej 80 m przez `THREE.LOD` albo istniejący mechanizm.
- [ ] **Step 2:** Przód wisi na `frontBumper`. Tył: nad dolną krawędzią klapy `trunk`, niżej `rearBumper`, według tych samych stref co `carDamageParts`. Wgniecenia
  przesuwają tablicę jako całość (`deformPositions` na jej środku i rogach).
- [ ] **Step 3:** Z częścią `frontLip`/`rearLip` z warsztatu sprawdzić geometrię zestawu w prostokącie tablicy: wystaje do 15 cm, to przesunąć tablicę przed nią; więcej, to ukryć.
- [ ] **Step 4:** Przekazać `plate={plateOf(obj)}` z `SceneObjects` i `CarryTool`; wrak ze stodoły bez tablic do ostatniego kroku odbudowy.
- [ ] **Step 5:** W grze: NB, NA Aliny, E46, Supra; zmiana zderzaka; rozbicie przodu i naprawa; numer 7-znakowy na małej tablicy; 10 razy wczytać inną halę
  i porównać `renderer.info.memory.textures`. Oczekiwane: bez wzrostu.
- [ ] **Step 6:** `npm run build`, `npm run lint`, commit `feat: number plates on the players' cars`.

### Task 5: Ruch, parkingi, komis i przyczepy

**Files:**
- Create: `src/plates/streetPlates.ts`
- Modify: `TrafficCars.tsx`, `ParkedCars.tsx`, `DealerLot.tsx`, `TrailerRig.tsx`, `BuiltTrailer.tsx`

**Interfaces (Produces):**

```ts
export function makeStreetPlates(max: number, moves: boolean): {
  root: THREE.Group; reset(): void;
  add(model: number, key: string | number, car: THREE.Matrix4, pose?: { dive: number; lean: number }): void;
  flush(): void; dispose(): void;
};
```

- [ ] **Step 1:** Dwie `InstancedMesh` (duże, małe), obie tablice auta to dwie instancje. Atrybut instancji z przesunięciem UV; przechył nadwozia liczony na CPU
  tak jak w `MOVE` z `trafficPack.ts` (`aboutZ(aboutX(p - 0.4))`).
- [ ] **Step 2:** Ruch: w `draw()` dla każdego auta bliżej niż 60 m, kluczem jest `key` auta. Obejmuje policję, zdarzenia i przebranego gracza, bo wszyscy idą przez `draw()`.
- [ ] **Step 3:** Parkingi: auta rysowane pełnym modelem, klucz `c.id`. Komis: klucz `boughtCarId(o.id)`, a numer z `plateOf`, żeby po zakupie się nie zmienił.
- [ ] **Step 4:** Przyczepy: tylna tablica, `streetPlate(streetIndex('trailer-' + type))`.
- [ ] **Step 5:** W grze w mieście: z bliska ruch, parking, komis, przyczepa i „Kameleon”; ukraść auto i porównać numer przed i po. Liczba klatek w tym samym miejscu
  przed zmianą i po niej: spadek najwyżej 3%.
- [ ] **Step 6:** `npm run build`, `npm run lint`, commit `feat: number plates in the traffic, on car parks, at the dealer and on trailers`.

### Task 6: Przegląd zdjęć i zamknięcie

**Files:** Modify: `src/plates/spotFixes.json`, `.claude/skills/nowe-auto/SKILL.md`, `scripts/assetto/README.md`, spec i plan (dodać do gałęzi)

- [ ] **Step 1:** `run.cjs shots` dla wszystkich aut i ruchu. Obejrzeć każdy arkusz: tablica leży na aucie, prosto, w swoim miejscu, jest jedna, ma dobry rozmiar.
- [ ] **Step 2:** Poprawki wpisać do `spotFixes.json`, powtórzyć zdjęcia poprawionych, aż lista będzie pusta. Tablice wtopione w teksturę zakryć naszą.
- [ ] **Step 3:** Próba w pokoju na dwóch kartach: ten sam numer u obu; link z układem i stary link sprzed zmiany wczytują się poprawnie.
- [ ] **Step 4:** Dopisać krok „zmierz miejsce na tablice” dla nowych aut.
- [ ] **Step 5:** Pełne sprawdzenie (`build`, `lint`, `server check`, `check-plates.ts`), commit, a PR dopiero po zgodzie właściciela.

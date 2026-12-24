# Stała hala: plan etapu 1

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** pokój z własnym kodem przeżywa tydzień przerwy: auta, meble, uszkodzenia i miesiąc czynszu stoją tak, jak zostały.

**Architecture:** serwer pokoi zapisuje każdą stałą halę do pliku JSON (`server/src/halls.ts`), a `Room` umie powstać z takiego
pliku. Gra dowiaduje się z `welcome`, że jest w stałej hali, zapamiętuje jej kod i trzyma kopię układu na wieczór bez
serwera. Miesiąc hali to pole sejfu, więc serwer nic o nim nie wie.

**Tech Stack:** TypeScript, React, Node 22 (`node:fs`), `ws`, Docker Compose. Bez nowych zależności.

**Spec:** `docs/superpowers/specs/2026-12-25-stala-hala-design.md`

## Global Constraints

- Tylko etap 1. Przycisk „Cofnij halę” to osobny plan; tu serwer jedynie odkłada kopie.
- `ROOM_PROTO` i `PEER_PREFIX` bez zmian: wszystkie nowe pola wiadomości są nieobowiązkowe.
- Przerwa to ponad 1 godzina od ostatniego zapisu. Zapis co 10 s, 7 kopii, usuwanie po 180 dniach, 3 zapamiętane hale.
- Serwer nie poznaje aut, tuningu ani czynszu.
- `server/src/halls.ts` uruchamia Node bez kompilacji: tylko wymazywalne typy, importy względne z `.ts`.
- Bez zestawu testów: `scripts/check-halls.ts`, dopisek w `scripts/check-rent.ts`, `npm run build`, `npm run lint`,
  `cd server && npm run check` i jedna próba w grze.
- Komentarze i commity po angielsku, teksty w grze po polsku. Nic nie wypychać i nie ruszać VPS-a bez zgody właściciela.

## Review Focus

1. Restart serwera w trakcie wieczoru nie może przestawić aut ani anulować rundy (zadanie 1, `away` po krótkiej przerwie).
2. „Stwórz pokój” z kodem istniejącej hali nie może jej nadpisać układem gracza (zadanie 2).
3. Katalog bez prawa zapisu: serwer działa dalej, a gra mówi, że hala się nie zapisze (zadanie 1 i 2).
4. Uszkodzony plik hali: wraca najnowsza kopia, zepsuty plik zostaje obok (zadanie 1).
5. Odświeżenie strony podczas wieczoru na kopii: napis o kopii zostaje (zadanie 5).

## Pliki

| Plik | Za co odpowiada |
| --- | --- |
| `server/src/halls.ts` (nowy) | pliki hal: odczyt, zapis, kopie, sprzątanie |
| `server/src/room.ts`, `server/src/index.ts` | pokój z pliku, stan do zapisu, kiedy zapisywać |
| `src/utils/roomProtocol.ts` | nowe pola `keep` i `hall` |
| `src/utils/halls.ts` (nowy) | hale zapamiętane w przeglądarce i kopia ostatniej |
| `src/utils/parkHome.ts` (nowy) | odstawienie aut pod halę, porządek po przerwie |
| `src/utils/multiplayer.ts`, `src/utils/roomSession.ts` | wejście do stałej hali i wieczór na kopii |
| `src/rent/rules.ts`, `rentItems.ts`, `rentStore.ts`, `useRent.ts` | miesiąc hali, anulowanie rundy |
| `src/App.tsx`, `src/components/ui/MultiplayerPanel.tsx` | przycisk powrotu, napisy, komunikaty |
| `scripts/check-halls.ts` (nowy) | sprawdzenie plików hal |
| `server/Dockerfile`, `docker-compose.yml`, `README.md`, `.gitignore` | wolumen i opis |

---

### Task 1: Pliki hal

**Files:** Create `server/src/halls.ts`, `scripts/check-halls.ts`

**Interfaces (Produces):**

```ts
export interface HallState { objects: unknown[]; damage: unknown[]; env: unknown; traffic: boolean }
export interface HallFile extends HallState { v: 1; code: string; savedAt: number }
export const AWAY_MS = 60 * 60_000;
export const BACKUPS = 7;
export const UNUSED_MS = 180 * 24 * 60 * 60_000;
export class HallStore {
  /** false: the folder cannot be written, no hall is permanent */
  readonly ok: boolean;
  constructor(dir: string, log: (text: string) => void);
  /** Makes a backup first when `away`. null: there is no such hall */
  load(code: string, now: number): { hall: HallFile; away: boolean } | null;
  /** Skips the write when nothing changed since the last one, unless `touch`. false: could not be written */
  save(code: string, state: HallState, now: number, touch?: boolean): boolean;
  /** `inUse`: codes of the rooms in memory, never removed */
  sweep(now: number, inUse: ReadonlySet<string>): void;
}
```

Pliki: hala `KOD.json`, kopia `KOD.<savedAt>.json`, zepsuty `KOD.broken-<now>`. Kod to tylko `A-Z0-9-`, więc kropka rozdziela
jednoznacznie. Zapis: `writeFileSync` do `KOD.tmp`, potem `renameSync`. Żadna metoda nie rzuca wyjątku: błąd idzie do `log`.
`KOD.json` bez poprawnego JSON-a albo bez tablicy `objects` jest zepsuty; wraca wtedy najnowsza czytelna kopia i `away: true`,
a bez kopii `null`. `load` nie zmienia `savedAt`.

- [ ] **Step 1:** Napisz `scripts/check-halls.ts` (`node:test`, `node:assert/strict`, katalog z `mkdtempSync`, w pierwszej linii
  `// node --experimental-strip-types scripts/check-halls.ts`). Testy, z `T = 1_800_000_000_000` i halą `HALINA`:

  - `a saved hall comes back whole`: po `save` nowy `HallStore` na tym samym katalogu oddaje te same `objects`, `damage`, `env`,
    `traffic`; nieznany kod daje `null`.
  - `a restart is not a break, an evening is`: `load(T + 60_000).away === false`, `load(T + AWAY_MS + 1).away === true`.
  - `an unchanged hall is not written again, but a visit counts`: drugi `save` z tą samą treścią w `T + 5000` zostawia
    `savedAt === T`; z `touch = true` daje `T + 5000`.
  - `backups: one an evening, seven at most, none for a visit without changes`: 9 wieczorów ze zmianą układu zostawia 7 plików
    kopii, najnowszy z układem sprzed ostatniego wejścia; dwa kolejne wejścia po przerwie bez zmian dodają najwyżej jeden.
  - `a broken file gives way to the newest backup`: po wpisaniu `{"v":1,` do `HALINA.json` wraca układ z najnowszej kopii,
    a w katalogu jest plik `HALINA.broken-…`.
  - `unused for half a year: gone with its backups`: `sweep(T + UNUSED_MS + 1, new Set())` usuwa wszystkie pliki `HALINA`,
    ale nie `HALINA-2.json` z nowszym `savedAt`; z `new Set(['HALINA'])` nie usuwa nic.
  - `no folder, no crash`: dla ścieżki wewnątrz zwykłego pliku `ok === false`, `save` zwraca `false`, `load` zwraca `null`.

- [ ] **Step 2:** `node --experimental-strip-types scripts/check-halls.ts` → FAIL, brak `halls.ts`.
- [ ] **Step 3:** Napisz `HallStore`. Kopię w `load` porównuj z najnowszą kopią bez `savedAt`; nazwę bierze z `savedAt` hali.
- [ ] **Step 4:** Ta sama komenda → wszystkie testy PASS. `cd server && npm run check` → bez błędów. Jeśli `tsc` nie przyjmie importu
  z `.ts`, sprawdź `allowImportingTsExtensions` w głównym `tsconfig.json`, bo `src/` już tak importuje.
- [ ] **Step 5:** `git commit -m "feat(server): files of permanent halls"`

### Task 2: Pokój z pliku

**Files:** Modify `src/utils/roomProtocol.ts`, `server/src/room.ts`, `server/src/index.ts`, `server/src/load.ts`

**Interfaces**
- Consumes: `HallStore`, `HallState`, `HallFile` z zadania 1.
- Produces:

```ts
// JoinRequest
/** With `create`: an own code, the hall is to be kept for good. Also when coming back to such a hall with `seed` */
keep?: boolean;
// ServerMessage 'welcome'
/** A permanent hall. `away`: this player is the first one after a break. `existed`: it was there before this request */
hall?: { away: boolean; existed: boolean };
// Room
constructor(code: string, req: JoinRequest, saved?: HallFile | null)
hall: boolean;
/** For the next `welcome` only */
away: boolean;
/** Cars being driven stand where they were last seen; damage without `impact` and without cars that are gone */
state(): HallState;
```

- [ ] **Step 1:** Dodaj pola do protokołu. `ROOM_PROTO` zostaje.
- [ ] **Step 2:** `Room`: z `saved` bierze układ, uszkodzenia, pogodę i ruch zamiast `req.seed`, przez te same `cleanObjects`, `setEnv`
  i `takeDamage`; `restored = true`, `rev = 1`. `state()` nakłada `poses` na układ jak `releaseCar`, ale niczego nie zmienia.
  `welcome` dostaje `hall` tylko w stałej hali, także przy `resumed`; `away` jest prawdziwe raz.
- [ ] **Step 3:** `admit` w tej kolejności:
  1. pokój w pamięci, `create`, ktoś w nim jest → `code_taken`;
  2. pokój w pamięci, `create`, pusty: stała hala zostaje, zwykły pokój powstaje od nowa jak dziś;
  3. brak pokoju, `resume` bez `seed` → `no_room`, bez czytania pliku (gra zaraz spyta drugi raz z `seed`);
  4. limit `MAX_ROOMS` → `busy`;
  5. jest plik → `new Room(code, req, saved)`, `seed` pominięty, `existed: true`;
  6. brak pliku i brak `seed` → `no_room`;
  7. z `seed`: jeśli `keep`, od razu `store.save`; `hall = true` tylko wtedy, gdy zwróci `true`.
- [ ] **Step 4:** Zapisy w `index.ts`: katalog `process.env.HALL_DIR || 'halls'`; `setInterval` 10 s zapisuje stałe hale z pamięci;
  `sweep()` pokojów przed usunięciem hali robi `save(…, touch = true)`; SIGTERM i SIGINT zapisują wszystko z `touch`, zanim
  zamkną połączenia; `store.sweep` przy starcie i raz na dobę. Do `/health` dodaj `halls: store.ok`.
- [ ] **Step 5:** `cd server && npm run check` → bez błędów. `npm run load -- ws://127.0.0.1:8787 4 5` przy działającym serwerze
  kończy się jak dotąd, bo `TEST-LOAD` nie wysyła `keep`; w katalogu hal nie ma `TEST-LOAD.json`.
- [ ] **Step 6:** Dopisz do `load.ts` tryb `node dist/load.js halls`, który na działającym serwerze sprawdza przez `ws`:
  - tworzy `TEST-HALL` z `keep` i jednym meblem, dostaje `hall: { away: false, existed: false }`, wychodzi przez `leave`;
  - drugi klient z `create`, `keep` i pustym układem dostaje `existed: true` i układ z meblem;
  - trzeci, samym `join` bez `seed`, po wyjściu drugiego też dostaje mebel;
  - przy każdej niezgodności rzuca wyjątek, na końcu wypisuje `halls ok`.
- [ ] **Step 7:** Uruchom go dwa razy, między nimi zatrzymując serwer SIGTERM i startując od nowa. Drugi raz pierwszy klient dostaje
  `existed: true`, więc skrypt przyjmuje obie wartości w pierwszym kroku. Oczekiwane: `halls ok`, plik `TEST-HALL.json` jest. Usuń go.
- [ ] **Step 8:** `git commit -m "feat(server): rooms with an own code are kept on disk"`

### Task 3: Miesiąc hali i porządek po przerwie

**Files:** Create `src/utils/parkHome.ts`. Modify `src/rent/rules.ts`, `src/rent/rentItems.ts`, `src/rent/rentStore.ts`,
`src/rent/useRent.ts`, `src/App.tsx`, `scripts/check-rent.ts`

**Interfaces (Produces):**

```ts
// rules.ts: the safe gets a month of its own, only in a permanent hall
| { t: 'safe'; round: Round | null; result: RoundResult | null; month?: number }
export const monthAfter = (month: number, won: boolean): number;
// rentItems.ts: no result and no penalty, the month stays; the bags, slips and cars handed over are gone
export function cancelRound(objects: SceneObject[]): SceneObject[];
// rentStore.ts: RentView
hallMonth: number | null;
// useRent.ts: RentRoom
hall: boolean;
// parkHome.ts
export function parkAwayCarsAtHome(objects: SceneObject[]): SceneObject[]; // moved from App.tsx as it is
export function tidyAfterBreak(objects: SceneObject[]): SceneObject[];
```

- [ ] **Step 1:** Dopisz do `check-rent.ts` test `the hall moves on only after a win`: `monthAfter(3, true) === 4`,
  `monthAfter(3, false) === 3`, `monthAfter(11, true) === 12`. Uruchom → FAIL. Dodaj `monthAfter` → PASS.
- [ ] **Step 2:** `sanitizeRentItem` czyta `month` sejfu funkcją `month()` tylko wtedy, gdy jest liczbą; inaczej pola nie ma.
- [ ] **Step 3:** `useRent.ts`:
  - `start()`: w stałej hali miesiąc to `getRent().hallMonth ?? getMonth()`, poza nią `getMonth()`;
  - `withRound` wpisuje `month` do sejfu tylko w stałej hali, także przy `callOwner`;
  - `settled` w stałej hali wpisuje `monthAfter(round.month, result.won)`, także dla rundy wniesionej z gry solo;
  - `settle` pomija `setMonth`, gdy `hallMonth !== null`; zwrot i komornik bez zmian.
- [ ] **Step 4:** `cancelRound`: bez trwającej rundy oddaje tę samą tablicę. Z rundą usuwa `roundObjects` i wstawia sejf
  z `round: null`, `result: null` i dotychczasowym `month`.
- [ ] **Step 5:** `tidyAfterBreak` = `cancelRound`, potem usunięcie kradzionych aut poza domem, potem `parkAwayCarsAtHome`
  i `bringTrailerHome`. „Dom” to ten sam warunek co w `parkAwayCarsAtHome` (teren hali albo stara hala).
- [ ] **Step 6:** `getRentRoom` w `App.tsx` ustawia na razie `hall: false`; zadanie 5 podłączy prawdziwą wartość.
- [ ] **Step 7:** `node --experimental-strip-types scripts/check-rent.ts` → PASS, `npm run build` → bez błędów.
- [ ] **Step 8:** `git commit -m "feat: the hall has its own month of the rent"`

### Task 4: Hale w przeglądarce

**Files:** Create `src/utils/halls.ts`

**Interfaces (Produces):**

```ts
/** The last one visited first, three at most */
export function knownHalls(): string[];
export function rememberHall(code: string): void;
/** Its copy goes too */
export function forgetHall(code: string): void;
export function saveHallCopy(code: string, objects: SceneObject[]): void;
export function loadHallCopy(code: string): SceneObject[] | null;
```

Klucze `localStorage`: `smardzow_halls_v1` (lista kodów) i `smardzow_hall_copy_v1` (`{ code, savedAt, objects }`, tylko jedna,
ostatnia hala). Odczyt listy przepuszcza tylko `isValidRoomCode`, odczyt kopii idzie przez `sanitizeLayoutPayload`.
Błędy pamięci przeglądarki są pomijane, jak w `autosave.ts`.

- [ ] **Step 1:** Napisz plik. `npm run build` → bez błędów.
- [ ] **Step 2:** `git commit -m "feat: the browser remembers permanent halls"`

### Task 5: Wejście, powrót i wieczór na kopii

**Files:** Modify `src/utils/multiplayer.ts`, `src/utils/roomSession.ts`, `src/App.tsx`

**Interfaces**
- Consumes: `keep`, `hall` z zadania 2; `tidyAfterBreak` z 3; `src/utils/halls.ts` z 4.
- Produces:

```ts
/** server: saved there. copy: a known hall without its server. unsaved: an own code nobody keeps. null: any other room */
export type HallMode = 'server' | 'copy' | 'unsaved' | null;
// MultiplayerManager
public getHallMode(): HallMode;
// MultiplayerCallbacks
onHall?: (hall: { code: string; away: boolean; alreadyThere: boolean }) => void;
/** Puts the copy of the hall in place of the current one. false: this browser has none */
takeHallCopy?: (code: string) => boolean;
// RoomSession
hall?: 'copy' | 'unsaved';
```

- [ ] **Step 1: Prośba.** `joinRequest` dodaje `keep: true` przy tworzeniu z własnym kodem i zawsze, gdy tryb to `server`.
- [ ] **Step 2: Odpowiedź.** `onServerWelcome`: z `msg.hall` tryb `server`, `rememberHall(code)` i `onHall`
  (`alreadyThere` = gracz tworzył, a `existed` jest prawdziwe). Bez `msg.hall` tryb to `unsaved` dla własnego kodu, inaczej `null`.
  `onHall` nie jest wołane przy cichym powrocie po zerwaniu (`resumed`).
- [ ] **Step 3: Bez serwera.** W `onServerEnd`, po istniejących gałęziach „byłem już w pokoju” i `code_taken`:
  - znana hala i `no_room`: `forgetHall`, rozłącz, błąd „Hali KOD nie ma już na serwerze. Możesz założyć ją od nowa tym samym
    kodem”;
  - znana hala i `unreachable`, `proto` albo `busy`: tryb `copy`, `openGuestPeer()` także przy tworzeniu;
  - nieznany własny kod przy tworzeniu: tryb `unsaved`, dalej jak dziś;
  - reszta jak dziś.
- [ ] **Step 4: Prowadzenie kopii.** W `openGuestPeer`, gdy tryb to `copy`, nie trwa ponowne łączenie i przyszło
  `peer-unavailable` dla kodu pokoju: zawołaj `takeHallCopy(code)`. Po `true` gracz zostaje hostem tego kodu przez PeerJS, bez
  pytania serwera; wydziel z `createRoom` wspólną część (`enterTrafficRoom(code, true)` i reszta), a tryb `copy` ma przetrwać
  `disconnect()`. Po `false` błąd: „Serwer nie odpowiada, a ta przeglądarka nie ma kopii hali KOD. Niech zacznie ktoś, kto był
  w niej ostatnio”.
- [ ] **Step 5: Odświeżenie.** Tryby `copy` i `unsaved` zapisz w `RoomSession.hall` i przywróć w `createRoom` i `joinRoom`
  z `resume`. `loadRoomSession` przepuszcza tylko te dwie wartości. Poza tym `disconnect()` zeruje tryb.
- [ ] **Step 6:** Po nieudanym powrocie w trakcie wieczoru (`failReconnect`) znana hala dostaje tekst „Serwer pokoi nie odpowiada.
  Kliknij „Wróć do KOD”, żeby grać na kopii”.
- [ ] **Step 7: App.**
  - `onHall`: przy `away` zapamiętaj to w refie, a w `onRemoteLayout`, zaraz po `applySyncedLayout` pierwszego układu, zrób raz
    `editObjects(tidyAfterBreak)`; różnicę wyśle istniejący efekt. Przy `alreadyThere` pokaż „Hala KOD już istnieje, wczytano ją”.
  - `takeHallCopy`: `loadHallCopy`, potem `clearAllCarDamage`, `applySyncedLayout`, `syncBaselineRef` i `pendingEditsRef` od zera,
    `awaitingRoomLayoutRef = false`, `clearJoinTimeout`.
  - W trybie `server`, gdy nie czekamy na układ, `saveHallCopy` razem z każdym autozapisem i przy „Opuść pokój”, z tym samym
    układem co autozapis (bez czynszu).
  - `getRentRoom().hall` = `getHallMode() === 'server'`.
- [ ] **Step 8:** `npm run build` i `npm run lint` → bez błędów.
- [ ] **Step 9:** `git commit -m "feat: come back to a permanent hall, or play on a copy without the server"`

### Task 6: Panel

**Files:** Modify `src/components/ui/MultiplayerPanel.tsx`, jego style, `src/App.tsx`

**Interfaces:** Consumes `knownHalls()` i `HallMode`. Nowe propsy: `halls: string[]`, `hallMode: HallMode`. Powrót używa
istniejącego `onJoinRoom(code)`.

- [ ] **Step 1:** Nad polem „Własny kod” dla każdej zapamiętanej hali przycisk „Wróć do KOD”; pierwszy `btn-primary`, dalsze
  `btn-secondary`. Gdy jest choć jedna hala, „Stwórz pokój” też jest `btn-secondary`, a nad nim stoi dzielnik „lub stwórz”.
  Przyciski są nieaktywne bez ksywki, jak „Dołącz”. Lista odświeża się po zmianie `status`.
- [ ] **Step 2:** Pod polem kodu: „Własny kod = stała hala, pusty = pokój na jeden wieczór”, tylko gdy jest `ROOM_SERVER_URL`.
- [ ] **Step 3:** W pokoju, pod kodem, przez cały czas:

  | `hallMode` | Tekst |
  | --- | --- |
  | `server` | Stała hala: zapisuje się sama |
  | `copy` | Stała hala KOD jest niedostępna. Gracie na kopii, zmiany nie zostaną |
  | `unsaved` | przez PeerJS: „Serwer nie odpowiada, ta hala się nie zapisze”; na serwerze: „Ta hala się nie zapisze” |

- [ ] **Step 4:** `npm run build` → bez błędów. `git commit -m "feat: the way back to the hall in the room panel"`

### Task 7: Wdrożenie, opis i próba

**Files:** Modify `server/Dockerfile`, `server/docker-compose.yml`, `server/README.md`, `.gitignore`

- [ ] **Step 1:** Dockerfile, przed `USER node`: `RUN mkdir /halls && chown node:node /halls` oraz `ENV HALL_DIR=/halls`.
  Compose: wolumen `halls:/halls` w usłudze `rooms` i `halls:` w `volumes`. `.gitignore`: `/server/halls/` i `/halls/`.
- [ ] **Step 2:** README: popraw „Pokoje są tylko w pamięci”, opis pustego pokoju i restartu. Dodaj część „Stałe hale”: gdzie leżą
  pliki, 7 kopii, pół roku, ręczny powrót do kopii (zatrzymaj `rooms`, podmień `KOD.json`, uruchom), ostrzeżenie „`docker compose
  down -v` kasuje wszystkie hale” i „po każdej zmianie `ROOM_PROTO` od razu zaktualizuj serwer, bo do tego czasu ekipa gra na kopii”.
- [ ] **Step 3:** Próba w grze z lokalnym serwerem (`VITE_ROOM_SERVER_URL=ws://127.0.0.1:8787`), jedna karta:
  1. utwórz `PROBA-1`, przestaw mebel, rozbij auto, zostaw je w mieście, wyjdź przyciskiem;
  2. zatrzymaj serwer i uruchom ponownie, kliknij „Wróć do PROBA-1”: mebel, uszkodzenie i auto w mieście są na miejscu;
  3. wyjdź, w `PROBA-1.json` cofnij `savedAt` o 2 godziny, zrestartuj serwer, wróć: auto stoi pod halą i nadal jest rozbite;
  4. wyjdź, zatrzymaj serwer, kliknij powrót: napis o kopii i przestawiony mebel; odśwież stronę: napis zostaje;
  5. uruchom serwer, wyjdź z kopii i wróć: zmian z kopii nie ma.
- [ ] **Step 4:** Usuń pliki próby. `npm run build`, `npm run lint`, `cd server && npm run check` → bez błędów.
  `git commit -m "docs(server): permanent halls"`

**Po scaleniu (tylko za zgodą właściciela):** na VPS-ie `git pull && docker compose up -d --build`, potem `/health` ma pokazać
`"halls":true`.

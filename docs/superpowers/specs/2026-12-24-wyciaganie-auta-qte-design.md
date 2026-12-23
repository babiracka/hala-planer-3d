# Wyciąganie auta w rytm (QTE), etap 1

Status: zaakceptowany 24.12.2026. Pomysł: Julek Migdziński.

## Po co

Wpadka na trasie ma być zabawą dla dwóch osób, a nie resetem auta. Kierowca buja autem, ziomek pcha,
obaj trafiają strzałki w rytm, jak w tańcu z GTA SA.

**Cele:** śmieszna wspólna akcja na 20–40 s; silnik rytmu, którego użyją etapy 2 i 3.
**Poza zakresem:** katalizatory (etap 2); dowód, przegląd, diagnosta i wyciek oleju (etap 3); muzyka z plików;
fizyka liny i zapadania kół.
**Czego unikać:** auto grzęźnie, gdy ktoś tylko parkuje albo przejeżdża trawnikiem; gracz sam zostaje bez wyjścia.

## Jak to działa

### Kiedy auto grzęźnie
- Miejsca: pułapki żwirowe Toru Poznań, rowy przy drogach (górskie są, zwykłe dochodzą w osobnej sesji), krzaki.
- Warunek: auto jechało ponad 30 km/h w ostatnich 4 s i w takim miejscu spadło poniżej 8 km/h na 0,7 s.
  Przejazd z rozpędu i spokojne parkowanie nic nie robią.
- Żwir na placu przy hali nie wciąga. W trakcie wyścigu auto nie grzęźnie.
- Zakopane auto stoi, gaz tylko mieli kołami i rzuca żwirem lub błotem.
- Po wyciągnięciu nie ugrzęźnie ponownie, dopóki nie wyjedzie z tego miejsca.

### Kto pomaga
- Drugi gracz pieszo, do 6 m od auta, naciska klawisz pomocy. Pasażer musi wysiąść.
- Pomaga jedna osoba naraz. Gdy odejdzie lub się rozłączy, gra staje, a postęp zostaje.
- Nikogo nie ma: klawisz X wzywa lawetę. Po 40 s auto stoi na najbliższej drodze.

### Gra
      KIEROWCA: BUJAJ            ZIOMEK: PCHAJ
      ←   ↑   →  [ ↑ ]           →   →   ↓  [ ← ]
              WYCIĄGANIE ███████░░░ 70%
                     RAZEM! x3

- 100 uderzeń na minutę, każdy ma inne strzałki. Kończy się przy 100%, dobra para potrzebuje 15–20 s.
- Idealnie +3, dobrze +2, pudło -2 (nie niżej niż 0).
- Obaj trafili to samo uderzenie: „RAZEM!” i dodatkowe punkty.
- Każde trafienie buja autem, a postęp przesuwa je w stronę wyjazdu.
- Sterowanie: strzałki albo WASD, krzyżak na padzie, cztery przyciski na telefonie.
- Pomagający ma pozę pchania. Po sukcesie pieszy tańczy (istniejący gest).
- Dźwięk: prosty bit z Web Audio, bez plików.

## Podejścia

1. **Każdy ocenia swoje strzałki u siebie, postęp liczy kierowca (wybrane).** Wspólny jest numer startowy
   sekwencji. Opóźnienie sieci nie psuje trafień, najwyżej postęp drgnie chwilę później.
2. Wspólny zegar co do milisekundy: rytm równy u obu, ale dużo więcej pracy, a efekt prawie niewidoczny.
3. Serwer jako sędzia: chroni przed oszukiwaniem, zbędne w grze dla znajomych.

Wybór „obaj naraz” jest decyzją właściciela. Wybór podejścia 1 i liczby powyżej to propozycje Claude'a.

## Dla wykonawcy

- `src/qte/rhythm.ts`: sekwencja z ziarna, ocena trafienia, punkty. Czysty kod, bez Reacta i sceny.
- `src/qte/stuckCar.ts`: grzęźnięcie, pomoc, laweta; wzór w `src/utils/tireOff.ts`, wpięcie obok `stepTireOff`
  w `Scene.tsx`. Szybka podróż zablokowana jak przy `isStranded`.
- Nakładka z torami strzałek; w trakcie gry strzałki i WASD nie sterują autem ani chodzeniem.
- Krzaki są dziś tylko rysowane: trzeba zachować ich pozycje dla kafla. Rów: jedno wspólne pytanie
  `isDitch(x, z)` w `src/city/cityWorld.ts` dla dróg górskich (`DITCH` w `mountainRoad.ts`) i zwykłych; dodaje je
  sesja, która robi rowy na mapie. Etap 1 może powstać wcześniej na rowach górskich.
- Jedna nowa wiadomość `rescue`. Kierowca wysyła stan przy zmianie i co sekundę (kto dołączy, też zobaczy),
  pomagający wysyła start i trafienia. Dane z sieci są sprawdzane. Host i serwer przekazują ją reszcie.
- Serwer pomija nieznane wiadomości, więc `ROOM_PROTO` 5 -> 6 i wiersz w `server/README.md`.
- Poza pchania na końcu listy gestów, ukryta w kole gestów.

## Sprawdzenie

`npm run build`, `cd server && npm run check` i jedna krótka próba w grze na dwóch kartach.

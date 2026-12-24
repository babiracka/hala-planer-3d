# Dowód, przegląd, diagnosta i wyciek oleju, etap 3

Status: zaakceptowany 24.12.2026. Wcześniej: `2026-12-24-wyciaganie-auta-qte-design.md` (etap 1),
`2026-12-24-katalizatory-qte-design.md` (etap 2).

## Po co

Mody i rozbite auto mają wreszcie śmieszne konsekwencje, a po nich jest co robić: naprawić i zdać
przegląd uczciwie albo znaleźć gościa, który przymknie oko.

**Cele:** krótka pętla „kontrola, brak dowodu, przegląd”; wyciek oleju, na którym ślizga się cały pokój;
brak katalizatora z etapu 2 w końcu coś znaczy.
**Poza zakresem:** punkty karne, OC, odholowanie, nowe budynki i postacie, poślizgi aut z ruchu na oleju.
**Czego unikać:** karania za samo tuningowanie; blokady jazdy; pościgu, którego nie da się uniknąć.

## Jak to działa

      mody / olej ──kontrola──► BRAK DOWODU ──patrol z bliska──► pościg
                                     │
                 ┌───────────────────┴────────────────────┐
         uczciwy przegląd                        diagnosta „po znajomości”
      (auto musi być legalne)                (trzeba go znaleźć i zapłacić)

### Utrata dowodu
- **Za same mody nikt nie goni.** Policja sprawdza auto dopiero, gdy i tak cię zatrzyma.
  Znajdzie usterkę: na mandacie jest „Zatrzymany dowód: neony, brak katalizatora”.
- **Wyciek oleju** widziany przez patrol to nowe wykroczenie: 1 gwiazdka, 500 zł, a przy zatrzymaniu
  także strata dowodu.
- Dowód należy do auta, nie do gracza. Kto weźmie auto kolegi bez dowodu, ma jego problem.
- Autem bez dowodu jeździ się normalnie. Patrol, który zobaczy je z mniej niż 40 m, rusza w pościg:
  1 gwiazdka, 1500 zł. Na pasku jazdy stoi „Brak dowodu”.
- W wyścigu i przy wyłączonej policji nic z tego nie działa.

### Co jest usterką
| Usterka | Kiedy |
|---|---|
| Brak katalizatora | wycięty (etap 2) |
| Wydech | „Prosta rura” |
| Szyby | „Ciemne” albo „Limo” |
| Neony | jakiekolwiek |
| Koła poza nadkolem | wystają ponad 10 mm |
| Spawany dyferencjał | „spaw” |
| Opony | przebita albo spadnięta |
| Stan auta | poniżej 70% |
| Wyciek oleju | cieknie |

Auto fabryczne i całe zawsze przechodzi. Silnik, obniżenie, spojlery i naklejki są legalne.

### Przegląd w rytm
      DIAGNOSTA: „HAMULEC!”
      →   ↑   ←  [ ↓ ]        ↑ gaz  ↓ hamulec  ← → kierownica
              PRZEGLĄD  ███████░░░ 11/16

- Siedzisz w aucie, które na czas przeglądu stoi. Diagnosta wydaje polecenia w rytm z etapów 1 i 2.
- 16 poleceń, ok. 20 s. Zalicza co najmniej 11 trafień, inaczej „Jeszcze raz, od początku”.

### Uczciwy przegląd
- Stacja „U Bogdana” przy hali. Stań autem przy dystrybutorze i naciśnij 4.
- Najpierw lista usterek. Jest choć jedna: „Z tym nie puszczę”, bez gry i bez opłaty, plus podpowiedź,
  gdzie dziś stoi szwagier.
- Auto legalne i przegląd zdany: dowód wraca, 98 zł.

### Diagnosta, który przymyka oko
- Co godzinę stoi na innej stacji benzynowej, dla wszystkich na tej samej. Nie ma go na mapie.
- Podpowiedź zawęża wybór: „Szwagier stoi dziś na Sucha Rura, północny wschód Wrocławia”.
  Zostaje zwykle 2–5 stacji. Na właściwej pojawia się „Psst, przegląd?” i działa klawisz 4.
- Usterki go nie obchodzą. Cena: 800 zł i 150 zł za każdą usterkę. Ten sam rytm to targowanie:
  każde trafienie zbija cenę o 3%. Przegrać się nie da.
- Dowód wraca z **pieczątką**: przy następnej kontroli policja przymyka oko na mody, raz. Pieczątka
  nie pomaga na wyciek oleju.

### Wyciek oleju
- Uderzenie przodem przy ok. 45 km/h lub więcej rozbija miskę: „Cieknie olej!”. Elektryki nie ciekną.
- Auto zostawia ciemną plamę co 4 m, a na postoju rosnącą kałużę do 1,5 m. Osiągi bez zmian.
- Koło na plamie ma ok. 35% przyczepności. Ślizgają się wszyscy, sprawca też, gdy wróci po śladach.
- Plama znika po 3 minutach. Jednocześnie leży najwyżej 120, najstarsze znikają pierwsze.
- Każde „Napraw”, także na trasie, kończy wyciek. Dowodu żadna naprawa nie zwraca.

## Podejścia

1. **Kontrola przy zatrzymaniu, przegląd na istniejących stacjach (proponowane).** Mało nowego kodu,
   modów można używać bez strachu, a szukanie diagnosty daje powód do jazdy po mieście.
2. Policja goni za widoczne mody: mocniejsze, ale prawie każde auto z warsztatu miałoby ciągły pościg.
3. Prawdziwa stacja kontroli z halą, rolkami i postaciami: ładniejsza, ale to osobny duży etap modeli.

Pomysły znajomego: dowód za mody i za olej, przegląd w aucie, diagnosta, plamy na drodze. Reszta to
propozycje Claude'a.

## Dla wykonawcy

- **Stan auta:** w `carDamage.ts` pola `papers` (0 ma, 1 zabrany, 2 z pieczątką) i `oilLeak`, prowadzone
  w `damageSync.ts` jak `noCat`, z oczyszczaniem. `signature` musi uznać oba za zmianę. `repairCar`
  zeruje `oilLeak`, a `papers` zostawia; `isCarDamaged` pomija `papers`.
- Serwer przekazuje te pola bez czytania: `ROOM_PROTO` i `PEER_PREFIX` bez zmian. Starsza gra ich nie
  zna i może je zgubić. Poza pokojem trwają do przeładowania strony, więc kara nigdy nie jest długa.
- **Usterki:** nowy `src/qte/faults.ts`, jedna funkcja dla policji i przeglądu. Koła: `pokeMm`, tylko gdy
  auto ma tuning, żeby fabryczne zawsze przeszło.
- **Policja:** `fines.ts` dostaje `oil` i `papers`. Wykrycie w `watch()`, zabranie dowodu w `caught()`,
  tylko gdy gracz jedzie.
- **Przegląd:** nowy `src/qte/inspection.ts` na `rhythm.ts` bez zmian; tor rysuje `RescueHud.tsx`.
  Auto trzymać jak przy `policeHolds()`; strzałki nie mogą wtedy sterować. Dotyk i pad jak w etapach 1 i 2.
- **Diagnosta:** stacja z numeru godziny i `hash`, więc bez wiadomości w sieci. Tylko stacje do 25 km od
  hali, bez „Petro Zenek” (w ekonomii to paser).
- **Olej:** nowy `src/utils/oil.ts`. Każdy gracz sam kładzie plamy pod ciekącymi autami, które widzi, więc
  nic nie trzeba wysyłać; kto dołączy później, nie zobaczy starych. Przyczepność w `kept(i)` w
  `updateSurfaceContact`, osobno dla każdego koła. Rysowanie jedną siatką instancji, względem
  `renderOrigin`, jak ślady opon w `DriftEffects.tsx`.
- **Pieniądze:** mandaty jak dziś w `addPoliceTotals`, ceny przeglądu tylko w napisie. Na gałęzi
  `claude/ekonomia` powstaje portfel, który zmienia te same pliki policji i zajmuje przy stacjach klawisze
  2 i 3. Jeśli trafi na `main` pierwszy, opłaty idą przez jego `wallet.ts`; ten etap na niego nie czeka.

## Sprawdzenie

`npm run build`, `npm run check` w `server/` i jedna próba w grze na dwóch kartach: wyciek i poślizg
drugiego gracza, zatrzymanie z utratą dowodu, odmowa i zdany przegląd, diagnosta z pieczątką.

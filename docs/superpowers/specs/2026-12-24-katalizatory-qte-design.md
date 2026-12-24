# Wycinanie katalizatorów w rytm (QTE), etap 2

Status: zaakceptowany 24.12.2026. Etap 1: `2026-12-24-wyciaganie-auta-qte-design.md`.

## Po co

Psikus dla ziomków: ktoś zostawia auto, wraca, odpala, a ono ryczy jak traktor. Wycinanie ma trzymać
w napięciu, bo pudła robią hałas.

**Cele:** skradanka na 20–40 s, sama albo we dwóch; śmieszny efekt, który słyszy cały pokój; brak
katalizatora jako gotowy powód do problemów na przeglądzie w etapie 3.
**Poza zakresem:** przegląd, dowód i olej (etap 3); wydawanie pieniędzy; policja ścigająca pieszego;
auta z ruchu ulicznego; model katalizatora i cięcie blachy.
**Czego unikać:** psikus psuje komuś jazdę; nie da się go cofnąć; auto znika z zabawy na dłużej.

## Jak to działa

### Kiedy można ciąć
- Gracz pieszo, do 2,35 m od stojącego auta z gry, w którym nikt nie siedzi. Wszędzie: w hali i w mieście.
- Podpowiedź „X: wytnij katalizator”. Gdy obok ktoś ugrzązł, X najpierw pomaga jemu.
- Nie da się: auto elektryczne, auto bez katalizatora, auto na lawecie lub podniesione na podnośniku.
- Swoje auto też można, więc da się grać samemu.

### Gra
      TY: TNIJ                       ZIOMEK: ZAGŁUSZAJ
      ←   ↑   →  [ ↑ ]               →   →   ↓  [ ← ]
              CIĘCIE  ███████░░░ 70%
              HAŁAS   ███░░░░░░░ 30%

- Ten sam rytm i sterowanie co w etapie 1: strzałki, WASD, krzyżak na padzie, przyciski na telefonie.
- **Tnący** kuca przy aucie. Idealnie +3, dobrze +2 do cięcia. Pudło: -2 i +20 hałasu.
- **Ziomek jest opcjonalny.** Podchodzi, naciska X i tańczy, żeby zagłuszyć szlifierkę. Jego trafienie
  zdejmuje 6 hałasu, pudło dodaje 8. Wspólne trafienie: „RAZEM!” i +1 do cięcia.
- Hałas sam opada o 2 na sekundę.
- Bezbłędny gracz potrzebuje sam ok. 35 s, z ziomkiem ok. 25 s.

### Jak się kończy
- **Cięcie 100%:** auto nie ma katalizatora, tnący dostaje „Masz katalizator! Skup dał 900 zł”.
  Licznik sztuk i złotych zapisuje się na urządzeniu, jak suma mandatów. Nic się za to nie kupuje.
- **Hałas 100%:** alarm. Auto wyje i miga przez 10 s, pokój widzi „Alarm w aucie: Halina!”, postęp
  przepada, a tego auta nie można ruszyć przez 60 s.
- **Ktoś wsiada do auta:** cięcie przerwane, „Właściciel wrócił!”.
- X albo Escape: przerwij, postęp przepada. Odejście ziomka niczego nie przerywa.

### Auto bez katalizatora
- Głośniejsze, bardziej chrapliwe i częściej strzela z wydechu. Słyszą to wszyscy. Osiągi bez zmian.
- Kto do niego wsiądzie, widzi raz: „Ktoś wyciął katalizator! W hali założysz nowy”.
- Naprawa za darmo: „Napraw” w hali. Na trasie „Napraw” robi tylko blachę, tak jak przy spadniętej oponie.

## Podejścia

1. **Skradanka z paskiem hałasu, ziomek opcjonalny (proponowane).** Daje napięcie i role inne niż
   w etapie 1, działa też, gdy w pokoju nikt nie chce pomagać.
2. Zawsze we dwóch, jak wyciąganie: najmniej pracy, ale to ta sama gra z innym napisem.
3. Legalny demontaż na podnośniku w hali: ładniejszy, ale wymaga animacji i traci cały żart.

Decyzje właściciela: katalizatory jako osobny etap, wspólny silnik rytmu. Reszta to propozycje Claude'a.

## Dla wykonawcy

- `src/qte/rhythm.ts` bez zmian. Nowy `src/qte/catTheft.ts`: wybór auta, cięcie, hałas, alarm.
  `RescueHud.tsx` rysuje tor dla obu gier; w danej chwili trwa tylko jedna.
- Postęp i hałas liczy tnący i rozsyła stan przy zmianie i co sekundę, jak kierowca w etapie 1.
- Dane idą istniejącą wiadomością `rescue` z nowymi `op`. Serwer przekazuje ją bez czytania (limit
  500 znaków), a starsza gra pomija nieznane `op`: `ROOM_PROTO` i serwer bez zmian. Dane z sieci sprawdzać.
- Dwie osoby zaczynają naraz: wygrywa mniejsze `peerId`, druga dostaje propozycję zagłuszania.
- Brak katalizatora to pole `noCat` w stanie uszkodzeń auta, prowadzone tak jak `tireOff`: `carDamage.ts`
  (eksport, import, `repairCar`, `isCarDamaged`) i `damageSync.ts` (odczyt, zapis, warunek „auto całe”).
  Dzięki temu trafia do wszystkich i zostaje w pokoju. Poza pokojem trwa do przeładowania strony.
- Dźwięk: zmiana `volume`, `rasp` i `popChance` tam, gdzie `CarAudio.tsx` podaje silnikowi `tunedSpec`.
  Szlifierka i alarm z Web Audio, bez plików, słyszalne z miejsca auta.
- Poza cięcia na końcu listy gestów, ukryta w kole. Zagłuszanie używa istniejącego tańca.
- Licznik w `localStorage`, wzór: `addPoliceTotals` w `src/police/policeStore.ts`.

## Sprawdzenie

`npm run build` i jedna krótka próba w grze na dwóch kartach: wycięcie we dwóch, alarm, dźwięk u drugiego
gracza, naprawa w hali.

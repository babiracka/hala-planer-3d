# Tablice rejestracyjne

Status: zatwierdzony przez właściciela 1.01.2027. Zasady są proste, większość pracy to położenie tablic na modelach.
✔ = decyzja właściciela, ◆ = propozycja autora.

## Po co

✔ Tablice to tylko wygląd. Auto ma domyślnie numer z regionu, w którym gracz ma halę, a indywidualny kupuje się w urzędzie.

**Cele:** ✔ każde auto ma polskie tablice z przodu i z tyłu: auta graczy, ruch uliczny i zaparkowane auta miejskie, a przyczepy z tyłu;
✔ auto z miejscem na małą tablicę ma małą; wszyscy w pokoju widzą te same numery.

**Poza zakresem:** ✔ urząd (osobna sesja) i jego ceny; zasady policji, kradzieży i komisu;
◆ gokarty i tramwaje.

**Czego unikać:** tablic wiszących w powietrzu, wbitych w zderzak albo podwójnych; zepsucia starych linków i zapisów.

## Jak to działa

    ┌──┬────────────────┐   ┌──┬────────────────┐   ┌──┬─────────┐
    │PL│  DWR 4K71      │   │PL│  D0 HALIN      │   │PL│  D 4K7  │
    └──┴────────────────┘   └──┴────────────────┘   └──┴─────────┘
      domyślna, 520 mm        indywidualna            mała, 305 mm

- **Region** zależy od położenia hali: Wrocław `DW`; gminy Siechnice, Czernica, Długołęka, Kąty Wrocławskie i Kobierzyce `DWR`;
  Oborniki Śląskie i Wisznia Mała `DTR`; Miękinia `DSR`; Poznań `PO`; każde inne miejsce `DWR`.
  Hala w Smardzowie leży w gminie Siechnice, więc dziś wszyscy mają `DWR`.
- ◆ **Domyślny numer** wynika z `id` auta: ten sam po każdym wczytaniu i u każdego gracza, bez wysyłania. Stare auta też go dostaną.
  Powtórka numeru jest możliwa, ale rzadka i nieszkodliwa.
- ◆ **Auto kupione w hali poza `DWR`** zapisuje numer przy zakupie, więc przeprowadzka ani sprzedaż go nie zmieniają.
- ◆ **Kopia auta w planerze** dostaje własny, domyślny numer.
- ◆ **NA Aliny** z domyślnego układu ma numer `DW 7LL88`, tak jak dziś na modelu. Inne NA mają zwykłe numery.
- ◆ **Indywidualny numer:** litera województwa, cyfra, potem 3–5 znaków A–Z i 0–9, bez Q i polskich liter.
  Cyfry mogą stać tylko na końcu, najwyżej dwie.
- ✔ **Mała tablica** (305 × 114 mm) jest tam, gdzie model ma na nią miejsce, głównie w autach z Japonii i USA. Jak w Polsce ma tylko
  literę województwa i 3 znaki, więc nie widać na niej powiatu. ◆ Wystarczy jedno małe miejsce, z przodu albo z tyłu, żeby auto miało
  obie małe, bo numer jest jeden. ◆ Indywidualny na małej ma po literze i cyfrze dokładnie 3 znaki, np. `D0 HAL`.
- ✔ **Ruch, zaparkowane auta i przyczepy** mają losowe numery. ◆ Losuje je stały klucz auta, więc wszyscy widzą to samo. Zwykle są to
  numery z okolicy (`DW`, `DWR`), czasem z innych stron Polski. Ukradzione auto zachowuje numer, który miało na ulicy.
- ◆ Zaparkowane auta rysowane z daleka jako prosta bryła nie mają tablic; pojawiają się, gdy auto dostaje pełny model.
- Tablica odpada razem ze zderzakiem albo klapą, na której wisi.

## Podejścia

1. ✔ **Automat z poprawkami (wybrane).** Skrypt wyznacza miejsca na modelach, człowiek poprawia nietrafione, gra czyta gotową tabelę.
2. **Ręcznie każde auto.** Najdokładniejsze, ale z ruchem to ponad 300 miejsc i tyle samo pracy przy każdym nowym aucie.
3. **Wykrywanie w trakcie gry.** Odrzucone: błędu nikt by nie zauważył przed graczami.

## Dla wykonawcy

- **Dane:** nieobowiązkowe pole `plate?: string` w `SceneObject`, tylko gdy numer różni się od domyślnego. Czyszczenie
  i porównanie w `sanitizeLayout.ts`.
- **Link:** nowe miejsce na końcu `ObjectTuple`. PR #223 dokłada tam dwa swoje (`customFlag`, `bannerId`), więc tablica idzie za nimi:
  jeśli ten PR wejdzie później, zostawić na nie dwa puste miejsca.
- **Sieć:** serwer przekazuje auta bez czytania pól, więc `ROOM_PROTO` i `PEER_PREFIX` powinny zostać. Sprawdzić przed końcem.
- **Nowy moduł** (np. `src/plates/`): region z położenia, numer z `id`, sprawdzanie numeru indywidualnego i jedna funkcja dla urzędu,
  która nadaje numer autu albo mówi, co jest z nim nie tak. Położenie hali w jednym miejscu: dziś Smardzów, po PR #223 wynajęta hala.
- **Położenie:** skrypt w `scripts/` korzysta z `BodyScan` i zapisuje dla każdego auta przód i tył (wysokość, głębokość, pochylenie)
  oraz rozmiar tablicy. To samo robi dla modeli z `traffic-cars.bin` i przyczep.
  Poprawki leżą w osobnym pliku, żeby ponowne uruchomienie ich nie kasowało. Zdjęcia przodu i tyłu: wzór w `scripts/catalog-thumbs`.
- **Rysowanie:** dwie płaskie siatki 520 × 114 mm na auto w części resorowanej, tekstura z canvas wspólna dla aut z tym samym numerem
  i zwalniana jak w `windowDecals.ts`. Z daleka można je ukryć.
- **Ruch i parkingi:** jedna siatka instancji na rozmiar tablicy, wspólna tekstura z gotową pulą numerów (np. 256) i przesunięcie UV na instancję.
  Bez osobnych tekstur i siatek na auto. Tablice mają się przechylać z nadwoziem tak jak w `trafficMaterial`, i nie dłużej niż z bliska.
  Auto przebrane w „Kameleonie” też musi mieć tablice, inaczej gracza od razu widać.
- **PR #229** dokłada 27 modeli do ruchu. Tabela położeń idzie w kolejności `FLEET`; po jego wejściu uruchomić skrypt ponownie.
- **Przyczepy:** tył lawety Bogdana i typów z `BuiltTrailer.tsx`.
- **Zderzaki z warsztatu** potrafią wystawać przed fabryczne. Tablica ma wtedy leżeć na nowym zderzaku albo zniknąć, nigdy pod nim.
- **Wtopione tablice** (NB, NA, laweta Bogdana, RX-7 FC, 929, 300ZX, Range Rover, Civic '67) gra pomija przy wczytaniu modelu. Inne wyjdą na zdjęciach.
- **Nowe auta:** dopisać krok do `.claude/skills/nowe-auto/SKILL.md` i `scripts/assetto/README.md`.
- Praca na osobnej gałęzi od aktualnego `main` i PR, bez ruszania niezapisanych zmian na `fix/raw-mouse`.

## Sprawdzenie

`npm run build`, `npm run lint`, `npm run check` w `server/`, przegląd zdjęć wszystkich aut z przodu i z tyłu oraz jedna próba w grze:
numer po ponownym wczytaniu i z linku, odpadnięcie zderzaka, inny zderzak z warsztatu, ten sam numer na drugiej karcie w pokoju,
ruch i parking w mieście z bliska oraz liczba klatek przed zmianą i po niej.

## Zostaje dla budującego

Nazwy plików i funkcji, krój liter, odległość ukrywania i sposób losowania znaków.

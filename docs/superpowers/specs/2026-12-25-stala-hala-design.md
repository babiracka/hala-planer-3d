# Stała hala ekipy

Status: zatwierdzony przez właściciela 25.12.2026.
Decyzje właściciela są oznaczone ✔. Punkty z ★ to propozycje autora, które właściciel widział w rozmowie i nie
zgłosił uwag. Punkty z ◆ doszły przy spisywaniu.

## Po co

Pokoje żyją tylko w pamięci serwera, więc każdy wieczór ekipa zaczyna prawie od zera. Stała hala to miejsce, do którego
się wraca: po tygodniu auta, meble, rozbite zderzaki i miesiąc czynszu są takie, jak je zostawiliśmy.

**Cele**

- Powrót do hali to jedno kliknięcie albo stary link.
- Ekipa ma jeden wspólny postęp w „Do 21:37”.
- Przypadkowe wyczyszczenie hali da się cofnąć.

**Poza zakresem:** konta, hasła, właściciel hali, baza danych, łączenie dwóch wersji hali, pamiątki i sezon (tylko miejsce
na nie), automatyczna aktualizacja VPS-a.

**Czego unikać:** cichego wpuszczenia ekipy do innej hali pod tym samym kodem; nadpisania zapisanej hali samym wejściem;
utraty hali przy aktualizacji serwera.

## Jak to działa dla gracza

- ✔ **Pokój z własnym kodem jest stałą halą.** Losowy kod to nadal pokój na jeden wieczór.
- **Pierwszy raz:** gracz wpisuje np. `HALINA` w pole „Własny kod” i tworzy pokój. ★ Hala zaczyna od tego, co ma teraz
  u siebie, razem z uszkodzeniami (tak jak dziś). Kto ma dobry układ w autozapisie, wczytuje go przed utworzeniem.
- **Powrót:** ◆ przycisk „Wróć do HALINA” na górze panelu pokoju. Gra pamięta 3 ostatnie stałe hale, w których gracz był.
  Działa też link `?room=HALINA` i wpisanie kodu, także wtedy, gdy w hali nikogo nie ma.
- ◆ **„Stwórz pokój” z kodem istniejącej hali** wchodzi do niej i mówi „Hala HALINA już istnieje, wczytano ją”. Układ
  gracza jej nie nadpisuje. Gdy ktoś w niej jest, zostaje dzisiejsze „kod zajęty” z przyciskiem „Dołącz”.
- ★ **Wejść i przestawiać może każdy, kto zna kod.** Bez haseł i ról. Prawa hosta (pogoda, ruch) ma pierwszy, kto wejdzie.
- ◆ W panelu stałej hali jest napis „Stała hala: zapisuje się sama”, a przy polu kodu: „Własny kod = stała hala,
  pusty = pokój na jeden wieczór”.
- **Prywatna hala** zapisana w przeglądarce przyciskiem „Zapisz” zostaje nietknięta.

```
┌ Multiplayer ───────────────────┐
│ [ Wróć do HALINA ]             │
│ ─────── lub stwórz ─────────   │
│ Własny kod [          ]        │
│ własny kod = stała hala        │
│ [ Stwórz pokój ]               │
└────────────────────────────────┘
```

## Co zapisuje hala, a co gracz

| Hala (plik na serwerze) | Gracz (przeglądarka, bez zmian) |
| --- | --- |
| auta: tuning, paliwo, historia, miejsce | portfel, zamówienia, katalizatory |
| meble, podnośniki, laweta | komornik |
| uszkodzenia aut | rekordy, odkryte miejsca, prawo jazdy |
| pogoda, pora, ruch uliczny | prywatny miesiąc czynszu |
| ✔ miesiąc czynszu, sejf, trwająca runda | autozapisy, prywatna hala |

Wyścigi, „Kameleon”, czat i czasy w tabeli pokoju nie są zapisywane.

### Miesiąc czynszu

✔ W stałej hali runda bierze miesiąc hali, niezależnie od tego, kto dzwoni do właściciela.

- ◆ Miesiąc to nowe, nieobowiązkowe pole sejfu, wpisywane tylko w stałej hali: przy starcie rundy i przy rozliczeniu
  (po wygranej następny). Sejf jest zwykłym przedmiotem w hali, więc serwer nie musi nic wiedzieć o czynszu.
- ◆ Gdy sejf nie ma tego pola, pierwsza runda bierze prywatny miesiąc osoby, która ją zaczyna. Tak jest w nowej hali,
  także wtedy, gdy twórca wniósł sejf po rundach solo. Trwająca runda solo wchodzi razem z halą, jak dziś.
- ★ Wygrana w stałej hali nie zmienia prywatnych miesięcy. Komornik i zwrot nadwyżki działają jak dziś.
- Wczytanie autozapisu lub pliku JSON już dziś zostawia sejf (`keepRent`), więc miesiąc przeżywa podmianę układu.
- ◆ Rundę przerwaną wyjściem wszystkich rozlicza po krótkiej przerwie pierwszy, który wróci, jak dziś. Po przerwie dłuższej
  niż godzina runda jest anulowana: nikt nie dostaje komornika, miesiąc zostaje, a wpłaty i oddane auta przepadają.
  To odpowiednik dzisiejszego zniknięcia pokoju po 5 minutach.

### Po przerwie

★ Gdy ekipa wraca po przerwie dłuższej niż ◆ godzina od ostatniego zapisu, auta porzucone poza terenem hali stoją
znów pod halą, razem z uszkodzeniami, a kradzione porzucone poza nim znikają. ◆ Kradzione auta na terenie hali zostają,
bo ktoś je tam przywiózł. Po krótszej przerwie albo restarcie serwera nic się nie przesuwa.

Robi to gra pierwszego gracza, który wejdzie, jako jedną zwykłą zmianę układu, razem z anulowaniem starej rundy. Ma już gotowe `parkAwayCarsAtHome`
i `bringTrailerHome`, a serwer mówi jej tylko, że hala wraca po przerwie.

## Zapis na serwerze

✔ Jeden plik JSON na halę, w katalogu podanym w `HALL_DIR`.

- **Zawartość:** wersja formatu, kod, czas zapisu, układ, uszkodzenia, pogoda i ruch. Pamiątki i sezon dostaną kiedyś
  własne pola obok.
- ◆ **Kiedy:** co 10 s, jeśli coś się zmieniło, gdy pokój się zamyka oraz przy SIGTERM/SIGINT przed wyjściem z programu.
  Prowadzone auto zapisuje się w ostatniej znanej pozycji. Nagła awaria kosztuje najwyżej ok. 10 s.
- ◆ **Jak:** najpierw plik tymczasowy, potem podmiana nazwy, żeby przerwany zapis nie zepsuł hali.
- ◆ **Wczytanie:** gdy pokoju nie ma w pamięci, a jest plik, pokój powstaje z pliku. Dane przysłane przez gracza (`seed`)
  są wtedy ignorowane, także po restarcie serwera, bo zapis z SIGTERM jest pełny.
- ◆ **Uszkodzony plik:** serwer odkłada go pod inną nazwą, wpisuje to do logu i bierze najnowszą kopię.
- **Nowa stała hala** powstaje tylko wtedy, gdy gra przy tworzeniu zaznaczy, że kod jest własny. Serwer nie odróżni go sam
  od losowego. W odpowiedzi na wejście serwer mówi, że to stała hala i czy wraca po przerwie.
- Limit 50 pokojów (`MAX_ROOMS`) dotyczy pokojów w pamięci, nie plików.

### Kopie

★ Serwer trzyma stan z 7 ostatnich wieczorów. ◆ Kopia powstaje przy wejściu po przerwie dłuższej niż godzina, zanim
cokolwiek się zmieni, i tylko wtedy, gdy hala różni się od poprzedniej kopii. Dzięki temu puste odwiedziny nie wypychają
starszych stanów.

### Sprzątanie

★ Hala, do której nikt nie wszedł przez pół roku, znika razem z kopiami. ◆ Serwer sprawdza to przy starcie i raz na dobę.
Każda wizyta liczy się jako użycie, nawet bez zmian.

### Zmiany formatu i aktualizacje

- Serwer nadal nie zna aut ani tuningu. Oddaje to, co zapisał, a każda gra czyści dane przez `sanitizeLayout`, tak jak
  stare zapisy lokalne. Obowiązuje ta sama zasada co dziś: listy się wydłuża, nigdy nie przestawia.
- ◆ `ROOM_PROTO` się nie zmienia, bo nowe pola w wiadomościach są nieobowiązkowe. Starszy serwer po prostu nie potwierdzi,
  że hala jest stała, a gra nie zapamięta wtedy hali i powie, że się nie zapisze.
- ◆ Pliki leżą w osobnym wolumenie Dockera, więc przeżywają zwykłą aktualizację (`git pull && docker compose up -d
  --build`). Kasuje je dopiero `docker compose down -v`; ostrzeżenie trafi do `server/README.md`. Katalog musi należeć do
  użytkownika `node`.

## Gdy serwera nie ma

✔ Ekipa gra wieczór na kopii, a zmiany z niego przepadają. Prawdziwa hala czeka nietknięta.

Dotyczy to każdego wejścia do stałej hali, którą gra pamięta (przycisk powrotu, link, wpisany kod, „Stwórz pokój”), gdy serwer
milczy, ma inny `ROOM_PROTO` albo nie ma miejsca:

1. Gra szuka pokoju z tym kodem u graczy (PeerJS), jak dziś, i dołącza, jeśli ktoś już go prowadzi.
2. Gdy go nie ma, gra zakłada go sama z ostatniej kopii tej hali w tej przeglądarce.
3. W obu przypadkach mówi: „Stała hala HALINA jest niedostępna. Gracie na kopii, zmiany nie zostaną”. Napis zostaje
   w panelu przez cały wieczór.

- ◆ **Skąd kopia:** gra trzyma osobno ostatni układ jednej, ostatnio odwiedzonej stałej hali i odświeża go razem
  z autozapisem. Zwykłe autozapisy nie wystarczą, bo godzina gry solo wypycha je z listy dziesięciu.
- ◆ **Bez kopii** gra nie zakłada pokoju i mówi, żeby zaczął ktoś, kto był w hali ostatnio.
- Kopia nie ma uszkodzeń ani sejfu. ◆ Czynsz działa w niej jak w zwykłym pokoju, z prywatnymi miesiącami.
- ◆ Gdy serwer wróci w trakcie, trwający pokój się nie przenosi. Kto wchodzi od nowa, trafia do prawdziwej hali.
- ◆ Gdy serwer działa, ale nie zna już hali (np. zniknęła po pół roku), gra mówi to wprost i usuwa przycisk powrotu.
  Kopii nie używa. Halę można założyć od nowa tym samym kodem.
- ◆ **Nowy własny kod bez serwera:** pokój powstaje u gracza, jak dziś, a gra mówi: „Serwer nie odpowiada, ta hala się nie
  zapisze”. To samo widać, gdy starszy serwer nie zna stałych hal.
- ◆ Kto nie zna hali, a wchodzi z linku, zachowuje się jak dziś: serwer, potem PeerJS. Komunikatu o kopii nie zobaczy.

Każde podniesienie `ROOM_PROTO` zamyka stałą halę do czasu aktualizacji VPS-a. Trzeba ją robić zaraz po takim wdrożeniu;
to także trafi do `server/README.md`.

## Podejścia

1. ✔ **Plik na serwerze pokoi (wybrane).** Jedna prawdziwa wersja, z uszkodzeniami, dostępna dla każdego o dowolnej porze.
   Serwer już teraz ma prawie cały stan w pamięci. Koszt: wolumen na VPS-ie i zależność od serwera.
2. **Kopia u każdego gracza, wygrywa najświeższa.** Działa bez serwera, ale gdy osoba z najświeższą kopią nie przyjdzie albo
   wyczyści przeglądarkę, ekipa dostaje starszą halę.
3. **Baza danych:** odrzucona. Przy kilku halach daje to samo co pliki, a trzeba ją utrzymywać.

## Etapy

Każdy etap to osobny plan i osobny PR. Po zatwierdzeniu planujemy tylko etap 1.

**Etap 1, „wracamy do swojej hali”:** wszystko powyżej, łącznie z odkładaniem kopii na serwerze. Do etapu 2 wyczyszczoną halę
ratuje autozapis w przeglądarce, ale bez uszkodzeń.

**Etap 2, „Cofnij halę”:** przycisk w panelu stałej hali z listą wieczorów.

- ★ Cofnąć może każdy w pokoju, a cofnięcie też da się cofnąć: ◆ stan sprzed niego trafia do osobnego, jednego miejsca na
  liście i nie wypycha wieczorów.
- ◆ Wracają układ i uszkodzenia. Sejf, czyli miesiąc czynszu, zostaje bieżący. W trakcie rundy przycisk nie działa.
- ◆ Przed cofnięciem gra pyta o potwierdzenie, a wszyscy widzą, kto cofnął halę i do którego wieczoru.
- Zwykła wiadomość o uszkodzeniach odrzuca starszy stan auta, więc serwer podmienia je w całości i wysyła
  `car_damage_all`, które zaczyna liczenie od nowa.
- Ten etap dodaje nowe wiadomości. Jeśli starszy serwer ich nie zna, przycisk ma się nie pokazać; `ROOM_PROTO` nie rośnie.

**Później:** pamiątki („ściana wstydu”) i sezon z tabelą miesiąca, każde jako osobny projekt.

**Sprawdzenie etapu 1:** `npm run build`, `cd server && npm run check` i jedna krótka próba z lokalnym serwerem: utworzyć
halę, rozbić auto, przestawić mebel, wyjść przyciskiem, uruchomić serwer ponownie, wrócić przyciskiem. Potem zatrzymać serwer
i wejść jeszcze raz: ma się pojawić komunikat o kopii.

## Zostaje dla budującego

Nazwy pól i plików, układ kopii w katalogu, wygląd panelu i dokładne teksty, domyślny katalog przy pracy lokalnej (nie może
trafić do repozytorium).

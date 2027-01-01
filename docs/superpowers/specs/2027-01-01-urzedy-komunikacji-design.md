# Urzędy komunikacji

Gracz kupuje w urzędzie tablice indywidualne. Zasady numerów i same tablice na autach: `2027-01-01-tablice-rejestracyjne-design.md`.

## Ustalenia

- Dwa urzędy w prawdziwych budynkach, za ich prawdziwym głównym wejściem (węzły wejść z OpenStreetMap): Urząd Miejski Wrocławia,
  Zapolskiej 4, i Starostwo Powiatowe, Kościuszki 131. Bez Poznania.
- W środku mała sala: recepcja, cztery okienka, krzesła. Tablice są w okienku 3.
- 1000 zł, za darmo przy wyłączonej ekonomii. Dowolne własne auto, nie musi stać pod urzędem. Zmiana od razu, widzą ją wszyscy.
  Dwóch graczy może mieć ten sam numer. Kradzione auto i gokart nie dostaną tablic.
- Na mapie jako „Urzędy komunikacji”, w telefonie z nawigacją.

## Podejścia

1. **Sala wycięta w prawdziwym budynku (wybrane).** Kafel dostaje przy wczytaniu dodatkowy przejazd (`passages`), więc otwór w ścianie,
   boki, strop i kolizje robi ten sam kod, co bramy. Pliki mapy zostają bez zmian.
2. Drzwi na ścianie i panel, jak w barach. Taniej, ale bez wnętrza.
3. Pawilon na działce obok. Łatwiejszy, ale nie tam, gdzie jest urząd.

## Części

- `src/office/offices.ts`: miejsca, wymiary, podłoga, ściany, okienka. Bez Reacta i three.js, bo czyta go też wątek kafli.
- `src/office/OfficeHalls.tsx`: wygląd. Jeden model przenoszony do najbliższego urzędu.
- `src/office/OfficeHud.tsx`, `PlatePanel.tsx`: rozmowa przy okienku i zakup.

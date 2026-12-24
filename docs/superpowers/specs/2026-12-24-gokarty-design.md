# Gokarty i tory kartingowe

## Cel

Wieczór na gokartach ze znajomymi: wsiadasz do karta obok hali albo na Torze Poznań, jedziesz po układzie
prawdziwego toru i widzisz czas okrążenia. Życzenie: „tory zrób takie jak prawdziwe”.

## Tory

| Tor | Skąd układ | Gdzie w grze |
| --- | --- | --- |
| Tor kartingowy na Torze Poznań, ok. 1,5 km, 12 m szerokości | OpenStreetMap, way 172189233 (850 m) i kawałek toru głównego (654 m) | w prawdziwym miejscu |
| GoKart Poznań, ok. 380 m, wąski i kręty | OpenStreetMap, way 1341655198 | wolne pole obok Toru Krzywa (prawdziwe miejsce leży poza światem gry) |

- Nawierzchnia, tarki, linia startu, bandy z opon tam, gdzie sąsiednie nitki są dość daleko od siebie.
- Pomiar okrążeń: punkty kontrolne po kolei, rekord w `localStorage`.
- Oba tory na mapie i w GPS.

## Gokarty

- Wypożyczalniany: ok. 70 km/h, osłony dookoła, silnik czterosuwowy.
- Wyścigowy: ok. 120 km/h, dwusuw, bez osłon.
- Zwykłe pozycje w katalogu aut, więc działają pokój, wyścigi i zapisy. Bez drzwi, szyb, świateł i pasażera.
- Modele budowane skryptem. Cztery karty czekają przy GoKart Poznań (gra odsyła auta z Toru Poznań do domu po każdym starcie).

## Podejścia

1. **Kart jako auto z katalogu (wybrane).** Jazda, sieć, dźwięk i zapisy działają bez osobnego kodu.
2. Osobny pojazd z własną fizyką. Wierniejszy, ale podwaja kod jazdy i sieci.
3. Tor wymyślony od zera. Prostszy, ale nie jest prawdziwy.

## Poza zakresem

Osobna fizyka karta, wypożyczalnia za pieniądze, boty, tory halowe (nie ma ich układów w OpenStreetMap).

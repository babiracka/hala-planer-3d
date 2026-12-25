# Zwiedzanie zabytków

## Po co

Powód, żeby jeździć po mieście i oglądać budynki, które i tak już w nim stoją. Odkryte miejsca zostają na mapie jako miniatury 3D, jak w GTA 6.

## Jak działa

1. Przy jednym z 24 zabytków Wrocławia, pieszo albo wolno jadąc autem, pojawia się przycisk „Zwiedzaj” (E).
2. Film trwa niecałe 8 s: zbliżenie, potem całość, nazwa i jedna ciekawostka. Można go pominąć. Auto w tym czasie stoi.
3. Pierwsze zwiedzanie daje 500 zł. Kolejne są za darmo i nic nie płacą.
4. Na mapie nieodkryty zabytek to „?”, a odkryty to miniatura prawdziwego modelu. Dotknięcie ustawia GPS.

## Rozważane podejścia

- **Modele z gry, renderowane raz do obrazka (wybrane).** Nie trzeba nowych plików, a miniatura zawsze zgadza się z budynkiem.
- Obrazki przygotowane wcześniej: szybszy start mapy, ale każda zmiana modelu wymaga nowego obrazka.
- Mapa w prawdziwym 3D: najładniejsza, ale to przepisanie całej mapy.

## Ograniczenia

- Identyfikatorów w `src/sights/sights.ts` nie zmieniamy: są w zapisach (`planer_hali_zabytki_v1`) i na liście wypłat (`zabytek:<id>`).
- `x` i `z` w `LANDMARKS` muszą być punktem, wokół którego zbudowano model (`new Kit`). Hala Stulecia i katedra miały inne wartości i stały przesunięte (Hala o ok. 44 m, katedra o 10 m); poprawione przy okazji.
- Podpis OpenStreetMap i GUGiK zostaje widoczny w filmie.

## Poza zakresem

Zabytki poza Wrocławiem, lektor, osobne nagrody za komplet.

# Galerie handlowe i podstawy pod parkingi wielopiętrowe

Zatwierdzone 2026-12-24.

**Cel:** galerie mają wyglądać jak galerie, a nie jak hale przemysłowe, i mieć gotowy sposób na dołożenie parkingu, po którym da się jeździć.

**Zakres**
- Wroclavia, Magnolia Park, Pasaż Grunwaldzki, Galeria Dominikańska i Korona jako osobne modele w `src/city/landmarks`, ze wspólnym zestawem części (`mall.ts`). Obrysy z mapy, wygląd uproszczony.
- Generator parkingu (`garage.ts`): z położenia, wymiarów i liczby pięter powstają płyty, rampy, barierki i miejsca, osobno dla fizyki i dla modelu.
- Jeden parking próbny przy Magnolii, tylko w wersji deweloperskiej.

**Poza zakresem:** prawdziwe parkingi przy galeriach, auta zaparkowane na piętrach, wnętrza galerii, Arkady Wrocławskie (rozbierane).

**Podejścia**
1. Osobne modele ze wspólnych części, jak Renoma (wybrane): każda galeria wygląda inaczej, kafle mapy bez zmian.
2. Lepsza tekstura dużych hal: najtaniej, ale wszystkie galerie nadal takie same.
3. Przebudowa kafli: wymaga danych źródłowych, których nie ma w repo.

**Fizyka pięter:** płyty trafiają do tej samej listy co wiadukty, więc gra sama wybiera poziom z wysokości gracza. Nowe są tylko płyty bez rysowania i barierki z dolną i górną wysokością.

# Serwer pokoi i kont

Mały program Node, który trzyma konta graczy i zastępuje hosta w pokojach multiplayer. Pokój nie zależy już od karty i łącza jednego
gracza i działa dalej, gdy jego twórca wyjdzie.

- Fizykę liczy komputer każdego gracza. Serwer pilnuje listy graczy, aut, układu hali, pogody, ruchu, czatu i uszkodzeń,
  sędziuje wyścigi i drift w parze oraz przekazuje pozycje.
- Głos idzie bezpośrednio między graczami (PeerJS), nie przez serwer.
- Pokój z losowym kodem jest tylko w pamięci. Pokój z własnym kodem to **stała hala**, zapisana w pliku. Konta też są
  w plikach, bez bazy danych.
- Bez serwera gra działa bez logowania, a pokój jest u gracza, który go stworzył. Wtedy strona jest otwarta dla każdego.

## Czego potrzebujesz

- **VPS:** 1 vCPU, 1 GB RAM, Ubuntu 24.04, publiczny adres IPv4. Najtańszy wariant wystarczy. Najlepiej w Polsce
  albo w Niemczech, bo od odległości zależy opóźnienie.
- **Domena** albo subdomena, np. `pokoje.twojadomena.pl`. Certyfikat HTTPS nie powstanie dla samego numeru IP.
- **Transfer:** pełny pokój (16 osób blisko siebie) to ok. 2 Mbit/s wychodzące, czyli ok. 1 GB na godzinę.

## Od pustego VPS-a do działającego adresu

1. U operatora domeny dodaj rekord **A**: nazwa `pokoje`, wartość = adres IP serwera.
2. Zaloguj się na serwer: `ssh root@ADRES_IP`
3. Zainstaluj Dockera i gita:

   ```bash
   curl -fsSL https://get.docker.com | sh && apt-get install -y git
   ```

4. Jeśli masz włączoną zaporę (`ufw status`), otwórz porty: `ufw allow 80,443/tcp`. Zaporę w panelu operatora VPS-a
   ustaw tak samo.
5. Pobierz grę:

   ```bash
   git clone --depth 1 https://github.com/babiracka/hala-planer-3d.git && cd hala-planer-3d/server
   ```

6. Wpisz domenę (podmień adres na swój):

   ```bash
   cp env.example .env && sed -i 's/pokoje.example.com/pokoje.twojadomena.pl/' .env
   ```

7. Uruchom. Pierwszy raz trwa parę minut:

   ```bash
   docker compose up -d --build
   ```

8. Otwórz w przeglądarce `https://pokoje.twojadomena.pl/health`. Powinno być widać `"ok":true`.

Po restarcie VPS-a serwer wstaje sam.

## Adres serwera w grze

Zbudowana gra łączy się z adresem `OUR_SERVER` w `src/utils/roomServer.ts`. Po przeniesieniu serwera wpisz tam nowy
(`wss://pokoje.twojadomena.pl`) i wypchnij na `main`.

Zmienna `VITE_ROOM_SERVER_URL` na Vercelu ma pierwszeństwo przed tym adresem. Jeśli jest ustawiona, zmień ją albo usuń
i zrób Redeploy. Ustawiona na pusty tekst wyłącza serwer, ale wtedy gra działa bez logowania i jest otwarta dla każdego.

Stwórz pokój w grze. Na dole panelu powinno być „pokój na serwerze”.

## Na co dzień

Polecenia uruchamiaj w `hala-planer-3d/server`.

| Co | Polecenie |
| --- | --- |
| Aktualizacja | `git pull && docker compose up -d --build` |
| Logi | `docker compose logs -f rooms` |
| Logi certyfikatu | `docker compose logs caddy` |
| Restart | `docker compose restart rooms` |
| Zużycie | `docker stats` |
| Zatrzymanie | `docker compose down` (bez `-v`!) |

`docker compose down -v` kasuje wszystkie stałe hale i konta.

**Aktualizacja automatyczna:** VPS co minutę sprawdza `main` i po nowym commicie uruchamia `server/update.sh`. Skrypt
buduje serwer i restartuje go tylko wtedy, gdy różni się od działającego. Nieudaną aktualizację ponawia co minutę.

- Włączenie (repo musi być w `/root/hala-planer-3d`):
  `systemctl link /root/hala-planer-3d/server/hala-update.service && systemctl enable --now /root/hala-planer-3d/server/hala-update.timer`
- Logi: `journalctl -u hala-update -n 50`
- Wyłączenie: `systemctl disable --now hala-update.timer`

**Kiedy aktualizować bez automatu:** nie po każdej zmianie w grze. Serwer nie zna aut ani tuningu, więc nowe modele działają od
razu. Trzeba go zaktualizować, gdy w `src/utils/roomProtocol.ts` wzrośnie `ROOM_PROTO`. Zrób to
od razu po wdrożeniu gry: do tego czasu gra tworzy pokoje bez serwera, a w stałych halach ekipa gra na kopii, z której nic
nie zostaje.

| `ROOM_PROTO` | Co doszło |
| --- | --- |
| 1 | pierwsza wersja |
| 2 | wyścigi: starszy serwer nie zna ich wiadomości |
| 3 | Góry Sowie: szersze granice mapy i pozycje pieszych powyżej 300 m |
| 4 | Tor Poznań w prawdziwym miejscu: szersze granice mapy i nowe położenie toru |
| 5 | Trasa Wrocław – Poznań: szersze granice mapy |
| 6 | wyciąganie zakopanego auta we dwóch: starszy serwer nie zna tej wiadomości |
| 7 | Trasa Wrocław – Góry Sowie i kolejne przełęcze: szersze granice mapy |
| 8 | rajdy: starty co 15 s, międzyczasy i kary w zasadach wyścigów |
| 9 | tryb Pilot: załoga z pilotem na miejscu pasażera w zasadach wyścigów |
| 10 | rajdy z kilku odcinków i strefa serwisowa w zasadach wyścigów |
| 11 | tryb „Kameleon”: serwer sędziuje rundę, starszy nie zna jego wiadomości |
| 12 | drift w parze: serwer sędziuje pojedynek, starszy nie zna jego wiadomości |
| 13 | Tor Krzywa w prawdziwym miejscu i autostrada A4 do niego: starszy serwer nie zna tych granic świata |
| 14 | otwarty serwer na 100 graczy: numer gracza ma w pozycjach osobny bajt |
| 15 | wygląd postaci: starszy serwer nie przekazuje go dalej |
| 16 | ekipy haliniarstwa: ogłoszenia i dołączanie, starszy serwer nie zna tej wiadomości |
| 17 | Poznań: szersze granice mapy |

Serwer ma w sobie zasady wyścigów (`src/race/engine.ts`), driftu w parze (`src/tandem/engine.ts`) i granice mapy (`src/city/bounds.ts`). Po ich zmianie też
podnieś `ROOM_PROTO`, inaczej stary serwer będzie sędziował po staremu i odrzucał trasy na nowych terenach.

Aktualizacja w trakcie gry to kilka sekund przerwy: gracze łączą się sami i odtwarzają pokój.

## Jak to działa

**Ten sam kod, ten sam pokój.** Kto tworzy albo dołącza, najpierw pyta serwer:

- Tworzenie: pokój powstaje na serwerze, a gdy ten nie odpowiada w 4 s, u gracza (PeerJS). Przy własnym kodzie gra
  sprawdza też, czy nie ma już takiego pokoju w PeerJS.
- Dołączanie: gdy serwer nie zna kodu albo milczy, gra szuka pokoju w PeerJS. Dołączanie nigdy nie tworzy pokoju.
- Pokój nigdy się nie przenosi, a po odświeżeniu strony gracz wraca w to samo miejsce.
- Zostaje jeden rzadki przypadek: ktoś, komu serwer nie odpowiada, tworzy w PeerJS pokój z kodem, który na serwerze już
  jest. Powstają wtedy dwa pokoje.

**Prawa hosta** (pogoda, ruch uliczny, wyścigi) ma twórca. Gdy wyjdzie, dostaje je gracz, który jest w pokoju najdłużej. Po
samym odświeżeniu strony twórca je odzyskuje.

**Zerwane połączenie.** Gra łączy się po cichu przez 12 s, a serwer trzyma miejsce, auto i fotel przez 20 s. Potem gra
próbuje jeszcze minutę, ale gracz wysiada z auta. Pusty pokój czeka na powrót 5 minut, chyba że wszyscy wyszli
przyciskiem „Opuść pokój”: wtedy znika od razu. Stała hala znika tak samo z pamięci, ale zostaje na dysku.

**Restart serwera.** Pokój odtwarza pierwszy gracz, który wróci: hala, uszkodzenia, pogoda i ruch. Stała hala wraca z dysku. Każdy wraca do swojego
auta. Czasy okrążeń w tabeli pokoju zaczynają się od nowa, a trwający wyścig przepada.

**Pozycje** nie czekają w kolejce. Gdy łącze gracza nie nadąża, serwer pomija stare i wysyła najnowszą.

**Otwarty serwer** (`SERWER`, `src/utils/publicServers.ts`) to stała hala dla wszystkich, na 100 graczy, w trybie
kreatywnym. Jest zawsze: zakłada ją pierwszy, kto wejdzie, ze zwykłego układu hali. Gdy jest w niej ponad 16 osób, 30 pozycji na
sekundę dostają tylko gracze bliżej niż 60 m albo na kursie kolizyjnym, reszta 10 lub 2 (`src/utils/netTiers.ts`). Zmierzone na
VPS-ie z 1 vCPU: 100 graczy, z których każdy ma kogoś obok, zajmuje ok. 90% procesora. Drugi taki serwer już się nie zmieści.

**Limity:** 16 graczy w pokoju, 100 na otwartym serwerze, 50 pokojów (`MAX_ROOMS`), 2 MB na wiadomość, 2000 obiektów w hali.

## Stałe hale

Kto stworzy pokój z własnym kodem, zakłada stałą halę. Zaczyna ona od tego, co ma u siebie, a potem każdy z kodem wraca do
tego, co zostało: auta, meble, uszkodzenia, pogoda, ruch i miesiąc czynszu.

- **Pliki** są w wolumenie `halls`, w kontenerze w `/halls`: `KOD.json` i kopie `KOD.<czas>.json`. Zapis jest co 10 s, przy
  wyjściu ostatniego gracza i przy zatrzymaniu serwera. W `/health` powinno być `"halls":true`; `false` znaczy, że nie da się
  tam pisać.
- **Kopie:** 7 ostatnich wieczorów. Kopia powstaje przy wejściu po ponad godzinie przerwy, jeśli coś się zmieniło.
- **Po takiej przerwie** auta zostawione w mieście stoją pod halą, a trwająca runda czynszu jest anulowana.
- **Sprzątanie:** hala, do której nikt nie zajrzał przez pół roku, znika razem z kopiami.

Powrót do kopii, gdy w hali nikogo nie ma:

1. Zatrzymaj pokoje: `docker compose stop rooms`
2. Zobacz kopie: `docker compose run --rm rooms ls -l /halls`
3. Podmień halę: `docker compose run --rm rooms cp /halls/KOD.CZAS.json /halls/KOD.json`
4. Uruchom: `docker compose start rooms`

## Konta

Konto może założyć każdy, w grze: nick i hasło. Na koncie jest wszystko, co gra zapisuje
w przeglądarce, poza ustawieniami komputera (grafika, dźwięk, kierownica, skrzynia, głosy).

- **Pliki** są w wolumenie `accounts`, w kontenerze w `/accounts`: jeden plik na gracza. Hasła są zahaszowane.
  W `/health` powinno być `"accounts":true`.
- **Limity:** 5 nowych kont na godzinę z jednego adresu IP i 1000 kont łącznie (`MAX_SIGN_UPS` i `MAX_ACCOUNTS`
  w `server/src/accounts.ts`). Restart serwera zeruje licznik adresów.
- **Zapis** idzie co 5 s, gdy coś się zmieniło. Gdy serwer nie odpowiada, zalogowany gracz gra dalej, a postępy
  zapiszą się później.
- **Jedna gra naraz:** gdy gracz wejdzie na konto w drugiej przeglądarce, pierwsza przestaje zapisywać i mówi o tym.
- **Zapomniane hasło:** `docker compose exec rooms node dist/passwd.js NICK` ustawia nowe i je wypisuje.
- **Usunięcie konta:** `docker compose exec rooms rm /accounts/nick.json` (nick małymi literami).
- **Kopia kont:** `docker compose cp rooms:/accounts ./kopia-kont`
- Nowe wpisy gry w `localStorage` trafiają na konto same, jeśli zaczynają się od `planer_hali_`. Wyjątki są w
  `src/account/account.ts`.

## Liga tygodnia

Wyniki są obok kont, w `/accounts/liga`: jeden plik na tydzień (numer tygodnia od 1970 roku). Zasady i lista wyzwań są
w `src/league/rules.ts`. Po ich zmianie zaktualizuj serwer, inaczej odrzuci wyniki z nowych wyzwań. `ROOM_PROTO` zostaje
bez zmian. Dopóki serwer nie zna ligi, wyniki czekają w przeglądarkach graczy.

Wykasowanie wyniku: zatrzymaj serwer, usuń wpis z pliku i uruchom go znowu.

## Praca nad serwerem

```bash
npm install        # w katalogu server
npm run dev        # ws://127.0.0.1:8787
npm run check      # typy (potrzebne też npm install w głównym katalogu)
npm run load       # 16 sztucznych graczy, serwer musi już działać
node dist/load.js ws://127.0.0.1:8787 100 # 100 na otwartym serwerze
npm run load halls # czy stała hala zostaje (zostawia po sobie TEST-HALL)
```

Lokalnie hale są w `server/halls` (inny katalog: `HALL_DIR`), a konta w `server/accounts` (`ACCOUNT_DIR`).
Pliki hal sprawdza `node --experimental-strip-types scripts/check-halls.ts` w głównym katalogu.

Gra z lokalnym serwerem: `VITE_ROOM_SERVER_URL=ws://127.0.0.1:8787 npm run dev` w głównym katalogu.

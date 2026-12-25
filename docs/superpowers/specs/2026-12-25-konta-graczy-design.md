# Konta graczy

**Cel:** zamiast wspólnego hasła na całą stronę każdy gracz ma własne konto, a postępy idą za nim na każdy komputer.

## Wybrane podejście
Konta na serwerze pokoi (`server/`), najpierw na prywatnym komputerze, potem na VPS-ie. Odrzucone: Supabase (darmowy
projekt usypia, a i tak będzie VPS) oraz funkcje Vercela (osobna baza i drugi zestaw kodu).

## Jak działa
- Rejestracja: nick, hasło, kod zaproszenia. Bez e-maila, nowe hasło ustawia opiekun serwera (`passwd.js`).
- Gra dalej zapisuje w `localStorage`. `src/account/account.ts` wysyła zmienione wpisy na serwer i przywraca je przed
  startem gry. Ustawienia grafiki, dźwięku i kierownicy zostają na komputerze.
- Nowe konto przejmuje postępy z przeglądarki. Zapisuje tylko przeglądarka, w której konto otwarto ostatnio.
- Adres serwera jest w `src/utils/roomServer.ts`, a `VITE_ROOM_SERVER_URL` może go zmienić. Bez serwera nie ma logowania.

## Poza zakresem
Logowanie przez Google i Discord, e-mail, blokada oszukiwania (zapis konta pochodzi z przeglądarki gracza),
sprawdzanie konta przy wejściu do pokoju.

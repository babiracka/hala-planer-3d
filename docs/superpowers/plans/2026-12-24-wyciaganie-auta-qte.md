# Wyciąganie auta w rytm: plan

**Goal:** dwóch graczy wyciąga zakopane auto, trafiając strzałki w rytm.
**Spec:** `docs/superpowers/specs/2026-12-24-wyciaganie-auta-qte-design.md`
**Constraints:** bez zestawu testów; komentarze po angielsku, teksty po polsku; `ROOM_PROTO` 6; dane z sieci sprawdzane.

1. `src/qte/rhythm.ts`: `arrowAt(seed, who, beat)`, `RhythmTrack` (`press`, `step`), punkty +3 / +2 / -2. Bez Reacta.
2. `src/qte/traps.ts`: `trapAt(x, z, rotY, length)` = żwir Toru Poznań, rów, krzak. `bushes.ts` pamięta krzaki kafli,
   `mountains.ts` dostaje `mountainDitch`.
3. `src/qte/carRescue.ts`: stan kierowcy i pomagającego, wiadomości, laweta. Wpięcie w `Scene.tsx`, `teleport.ts`,
   `PoznanHUD.tsx`, `gamepad.ts`.
4. Wiadomość `rescue`: `multiplayer.ts`, `server/src/room.ts`, `roomProtocol.ts`, `server/README.md`.
5. `RescueHud.tsx` (tor strzałek, pasek, przyciski dotykowe), dźwięk, gest `push` ukryty w kole gestów.
6. `npm run build`, `npm run lint`, `cd server && npm run check`, próba na dwóch kartach.

**Review focus:** pomagający znika w trakcie gry; kierowca wysiada; dwóch chętnych naraz; laweta w trakcie ładowania
terenu; auto z lawetą na haku nie grzęźnie.

// PostToolUse (Write|Edit): reminds of the protocol numbers when a file they depend on has been edited. Never blocks.
import { readFileSync } from 'node:fs';

const { tool_input: input = {} } = JSON.parse(readFileSync(0, 'utf8'));
const file = (input.file_path ?? '').replaceAll('\\', '/');
if (/\/src\/(city\/bounds|race\/engine|utils\/(roomProtocol|netCodec|multiplayer))\.ts$/.test(file)) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: 'Ten plik współtworzy protokół pokoju. Jeśli zmieniły się granice świata, zasady wyścigów, format pozycji albo wiadomości, których starszy serwer nie zrozumie, podnieś ROOM_PROTO w src/utils/roomProtocol.ts (raz na PR) i dopisz wiersz do tabeli w server/README.md. Po niezgodnej zmianie wiadomości między graczami podnieś też PEER_PREFIX w src/utils/multiplayer.ts. Przy innych zmianach nic nie rób.',
    },
  }));
}

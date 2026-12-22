/**
 * The one room code rule, shared by create, join, `?room=` links and the reload resume:
 * 4-16 characters of A-Z and 0-9, single hyphens allowed inside.
 * PeerJS ids must not start or end with a separator nor repeat one (and our id prefix ends
 * with a hyphen, so the same holds for the code itself).
 */

export const ROOM_CODE_MIN = 4;
export const ROOM_CODE_MAX = 16;

const CUSTOM_CODE_KEY = 'smardzow_room_custom_code_v1';

/** For a text field while the user types: keeps a trailing hyphen ("EKIPA-" then "1") */
export function normalizeRoomCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/Ł/g, 'L') // has no Unicode decomposition
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_\u2010-\u2015]+/g, '-')
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-/, '')
    .slice(0, ROOM_CODE_MAX);
}

/** The code as it is actually used; may still be too short, see isValidRoomCode */
export function sanitizeRoomCode(raw: string): string {
  // Strip after slicing: the cut can leave a hyphen at the end
  return normalizeRoomCodeInput(raw).replace(/-$/, '');
}

export function isValidRoomCode(code: string): boolean {
  return code.length >= ROOM_CODE_MIN && sanitizeRoomCode(code) === code;
}

export const ROOM_CODE_TOO_SHORT = `Kod za krótki: minimum ${ROOM_CODE_MIN} znaki (litery, cyfry, myślnik w środku)`;

export function roomCodeTakenMessage(code: string): string {
  return `Kod ${code} jest już zajęty. Wybierz inny albo dołącz do tego pokoju`;
}

/** Last own code a room was successfully opened with, offered again next time */
export function loadCustomRoomCode(): string {
  try {
    const code = sanitizeRoomCode(localStorage.getItem(CUSTOM_CODE_KEY) ?? '');
    return isValidRoomCode(code) ? code : '';
  } catch {
    return '';
  }
}

export function saveCustomRoomCode(code: string): void {
  try {
    localStorage.setItem(CUSTOM_CODE_KEY, code);
  } catch {
    // ignore (private mode / quota)
  }
}

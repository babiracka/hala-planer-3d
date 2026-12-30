import { isDeadTrabant } from '../../barn/trabant';
import React, { useEffect, useMemo, useState } from 'react';
import { Car, Check, Crown, Link2, Loader2, LogOut, Users, Volume2, X } from 'lucide-react';
import { CATALOG, SceneObject } from '../../types';
import { CAR_DRIFT_SPECS } from '../../utils/driftPhysics';
import { passengerSeatCount } from '../../utils/carSeats';
import { assignPlayerColors } from '../../utils/playerColors';
import { isTyping, isUiModalOpen } from '../../utils/uiModal';
import {
  MAX_MULTIPLAYER_PLAYERS,
  MultiplayerPlayer,
  MultiplayerStatus,
} from '../../utils/multiplayer';
import type { HallMode } from '../../utils/halls';
import { isPublicServer, PUBLIC_SERVER, PUBLIC_SLOTS, roomSlots } from '../../utils/publicServers';
import { accountNick } from '../../account/account';
import { playersOnPublicServer, ROOM_SERVER_URL } from '../../utils/roomServer';
import {
  isValidRoomCode,
  loadCustomRoomCode,
  normalizeRoomCodeInput,
  ROOM_CODE_TOO_SHORT,
  sanitizeRoomCode,
} from '../../utils/roomCode';
import { gameMode, isNormalMode, isRoomMode, MODES, type GameMode } from '../../mode/gameMode';

interface MultiplayerPanelProps {
  open: boolean;
  isMobile?: boolean;
  onClose: () => void;
  status: MultiplayerStatus;
  error: string | null;
  /** The error is "own code taken": the code to offer joining */
  takenCode?: string | null;
  /** Progress notice while status is `reconnecting` */
  notice?: string | null;
  /** Short build id, shown in the lobby (host and guests must match) */
  appVersion?: string;
  /** The room is on the room server, not at a player's */
  viaServer?: boolean;
  /** Permanent halls this browser has been to, the last one first */
  halls: string[];
  hallMode: HallMode;
  roomCode: string | null;
  initialJoinCode: string;
  nickname: string;
  onNicknameChange: (name: string) => void;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  cars: SceneObject[];
  drivingCarId: string | null;
  /** `customCode` empty: random code. `mode`: for everybody in the room */
  onCreateRoom: (customCode: string | undefined, mode: GameMode) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onCopyRoomLink: () => void;
  onSelectCarToDrive: (carId: string) => void;
  /** Get in as a passenger */
  onRideCar: (carId: string) => void;
  onExitCar: () => void;
  /** Voice chat controls, shown while in a room */
  raceSlot?: React.ReactNode;
  voiceSlot?: React.ReactNode;
  /** Players whose voice is currently heard (speaking indicator) */
  speakingPeerIds?: ReadonlySet<string>;
}

export const MultiplayerPanel: React.FC<MultiplayerPanelProps> = React.memo(({
  open,
  isMobile = false,
  onClose,
  status,
  error,
  takenCode = null,
  notice = null,
  appVersion,
  viaServer = false,
  halls: allHalls,
  hallMode,
  roomCode,
  initialJoinCode,
  nickname,
  onNicknameChange,
  players,
  localPeerId,
  cars,
  drivingCarId,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onCopyRoomLink,
  onSelectCarToDrive,
  onRideCar,
  onExitCar,
  raceSlot,
  voiceSlot,
  speakingPeerIds,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [customCode, setCustomCode] = useState(loadCustomRoomCode);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState(gameMode);
  const playerColors = useMemo(() => assignPlayerColors(players), [players]);

  useEffect(() => {
    if (!open) return;
    // Like the settings. Under the map or while typing Escape belongs to those
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isTyping(e.target) && !isUiModalOpen()) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const inLobby = open && status !== 'connected';
  const [onPublic, setOnPublic] = useState<number | null>(null);
  useEffect(() => {
    if (!inLobby || !ROOM_SERVER_URL) return;
    let gone = false;
    const ask = () => void playersOnPublicServer().then((n) => { if (!gone) setOnPublic(n); });
    ask();
    const timer = window.setInterval(ask, 10_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, [inLobby]);

  if (!open) return null;

  // It has a button of its own
  const halls = allHalls.filter((code) => !isPublicServer(code));

  const isConnected = status === 'connected' && roomCode !== null;
  const isReconnecting = status === 'reconnecting';
  const isConnecting = status === 'connecting' || isReconnecting;
  const solo = !isConnected && !isConnecting && !initialJoinCode;

  const hallNote =
    hallMode === 'server'
      ? 'Stała hala: zapisuje się sama'
      : hallMode === 'copy'
        ? `Stała hala ${roomCode ?? ''} jest niedostępna. Gracie na kopii, zmiany nie zostaną. Odśwież grę, żeby spróbować wrócić`
        : hallMode === 'unsaved'
          ? viaServer ? 'Ta hala się nie zapisze' : 'Serwer nie odpowiada, ta hala się nie zapisze'
          : null;

  const handleCopy = () => {
    onCopyRoomLink();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const hasInviteCode = Boolean(initialJoinCode);

  // What would actually be used (a trailing hyphen is only kept while typing)
  const joinTarget = sanitizeRoomCode(joinCode);
  const ownCode = sanitizeRoomCode(customCode);
  const joinTooShort = joinCode !== '' && !isValidRoomCode(joinTarget);
  const ownTooShort = customCode !== '' && !isValidRoomCode(ownCode);
  const createDisabled = isConnecting || !nickname.trim() || ownTooShort;
  const createRoom = () => onCreateRoom(customCode || undefined, mode);

  const codeInputProps = {
    type: 'text',
    autoCapitalize: 'characters',
    autoCorrect: 'off',
    autoComplete: 'off',
    spellCheck: false,
    disabled: isConnecting,
  } as const;

  const joinInput = (
    <input
      {...codeInputProps}
      value={joinCode}
      onChange={(e) => setJoinCode(normalizeRoomCodeInput(e.target.value))}
      placeholder="Kod pokoju"
      aria-label="Kod pokoju, do którego dołączasz"
    />
  );

  const ownCodeField = (
    <div className="mp-field">
      <label htmlFor="mp-own-code">Własny kod, jeśli chcesz</label>
      <input
        {...codeInputProps}
        id="mp-own-code"
        className="mp-code-input"
        value={customCode}
        onChange={(e) => setCustomCode(normalizeRoomCodeInput(e.target.value))}
        placeholder="losowy"
      />
      {ownTooShort && <span className="mp-code-hint">{ROOM_CODE_TOO_SHORT}</span>}
      {ROOM_SERVER_URL && <span className="mp-hint">Z własnym kodem hala zostaje na stałe, bez niego pokój znika po grze</span>}
      <span className="mp-field-label" id="mp-mode">Tryb pokoju</span>
      <div className="segment" role="group" aria-labelledby="mp-mode">
        {MODES.map(([id, name]) => (
          <button key={id} type="button" className={id === mode ? 'active' : ''} aria-pressed={id === mode} disabled={isConnecting} onClick={() => setMode(id)}>{name}</button>
        ))}
      </div>
      <span className="mp-hint">
        Obowiązuje wszystkich w pokoju. {mode === 'normal' ? 'Każdy ma własne pieniądze i poziom.' : 'Bez poziomów, z teleportami i darmowym katalogiem.'}
        {mode !== gameMode() && ' Gra wczyta się od nowa, a po wyjściu wrócisz do swojego trybu.'}
      </span>
    </div>
  );

  const carList = (
    <>
      <div className="mp-section-title" style={{ marginTop: 10 }}>
        Auta
      </div>
      <div className="mp-car-list">
        {cars.map((car) => {
          const occupant = players.find((p) => p.carId === car.id);
          const riders = players.filter((p) => p.ride?.carId === car.id);
          const isRiding = riders.some((p) => p.peerId === localPeerId);
          const isMine = car.id === drivingCarId || occupant?.peerId === localPeerId || isRiding;
          const isTakenByOther = Boolean(occupant && occupant.peerId !== localPeerId);
          const canRide = isTakenByOther && riders.length < passengerSeatCount(car.kind);
          const isBroken = isDeadTrabant(car);
          const drivetrain = CAR_DRIFT_SPECS[car.kind]?.drivetrain;
          return (
            <div
              key={car.id}
              className={`mp-car-row ${isMine ? 'mine' : ''} ${isTakenByOther && !canRide && !isRiding ? 'taken' : ''}`}
              onClick={() => {
                if (isMobile && !isMine && !isTakenByOther) {
                  onSelectCarToDrive(car.id);
                }
              }}
            >
              <div className="mp-car-info">
                <span
                  className="mp-car-swatch"
                  style={{ background: car.color ?? CATALOG[car.kind].defaultColor }}
                />
                <div>
                  <div className="mp-car-name">
                    {car.label}
                    {drivetrain && !isBroken && (
                      <span className={`drivetrain-tag dt-${drivetrain.toLowerCase()} mp-dt-tag`}>
                        {drivetrain}
                      </span>
                    )}
                  </div>
                  <div className="mp-car-sub">
                    {isTakenByOther && !isRiding
                      ? `Zajęte: ${occupant!.nickname}`
                      : isMine
                        ? isRiding ? 'Jedziesz jako pasażer' : 'Twoje aktywne auto'
                        : isBroken
                          ? 'Nie odpala (statyczny)'
                          : CATALOG[car.kind].shortName}
                  </div>
                </div>
              </div>
              {isMine ? (
                <button className="btn-secondary mp-car-btn" onClick={onExitCar}>
                  Wysiądź
                </button>
              ) : (
                <button
                  className="btn-primary mp-car-btn"
                  disabled={isTakenByOther && !canRide}
                  onClick={() => (canRide ? onRideCar : onSelectCarToDrive)(car.id)}
                >
                  <Car size={12} />
                  <span>{canRide ? 'Jako pasażer' : isTakenByOther ? 'Zajęte' : 'Jedź'}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div
      className={`mp-panel ${isMobile ? 'mobile-sheet' : ''}`}
      role="dialog"
      aria-label="Pokój"
    >
      <div className="mp-header">
        <div className="mp-title">
          <Users size={15} />
          <span>{hasInviteCode && !isConnected ? 'Dołącz do gry' : 'Pokój'}</span>
          {isConnected && (
            <span className="mp-pill">
              {players.length}/{roomSlots(roomCode)}
            </span>
          )}
        </div>
        <button className="icon-btn" onClick={onClose} title="Zamknij panel">
          <X size={14} />
        </button>
      </div>

      {hasInviteCode && !isConnected && !isReconnecting && (
        <div className="mp-invite-banner">
          <span>Zaproszenie do pokoju</span>
          <strong>{joinCode || initialJoinCode}</strong>
        </div>
      )}

      {/* Nickname input */}
      <div className="mp-field">
        <label htmlFor="mp-nick">Twoja ksywka</label>
        <input
          id="mp-nick"
          type="text"
          maxLength={20}
          value={nickname}
          disabled={isConnected || isConnecting || accountNick() !== null}
          title={accountNick() === null ? undefined : 'Ksywka z Twojego konta'}
          onChange={(e) => onNicknameChange(e.target.value)}
          placeholder="np. DriftKing"
        />
      </div>

      {error && (
        <div className="mp-error" role="alert">
          {error}
          {takenCode && (
            <button
              className="btn-primary full mp-error-action"
              onClick={() => onJoinRoom(takenCode)}
              disabled={isConnecting || !nickname.trim()}
            >
              <span>Dołącz do pokoju {takenCode}</span>
            </button>
          )}
        </div>
      )}

      {isReconnecting ? (
        <div className="mp-reconnect" role="status" aria-live="polite">
          <div className="mp-reconnect-row">
            <Loader2 size={16} className="mp-spin" />
            <span>{notice || `Łączę ponownie z pokojem ${roomCode ?? ''}…`}</span>
          </div>
          <button className="btn-secondary full" onClick={onLeaveRoom}>
            Anuluj
          </button>
        </div>
      ) : !isConnected ? (
        <div className="mp-lobby">
          {hasInviteCode ? (
            <>
              <button
                className="btn-primary full mp-big-cta"
                onClick={() => onJoinRoom(joinTarget)}
                disabled={isConnecting || !isValidRoomCode(joinTarget) || !nickname.trim()}
              >
                <Users size={16} />
                <span>{isConnecting ? 'Łączę…' : `Dołącz do pokoju ${joinTarget}`}</span>
              </button>

              <div className="mp-divider">
                <span>inny kod</span>
              </div>

              <div className="mp-join-row">{joinInput}</div>
              {joinTooShort && <span className="mp-code-hint">{ROOM_CODE_TOO_SHORT}</span>}

              <div className="mp-divider">
                <span>lub własny pokój</span>
              </div>

              {ownCodeField}
              <button className="btn-secondary full" onClick={createRoom} disabled={createDisabled}>
                Stwórz pokój
              </button>
            </>
          ) : (
            <>
              {ROOM_SERVER_URL && (
                <>
                  <button
                    className="btn-primary full mp-big-cta"
                    onClick={() => onJoinRoom(PUBLIC_SERVER)}
                    disabled={isConnecting || !nickname.trim() || onPublic === null || onPublic >= PUBLIC_SLOTS}
                  >
                    <Users size={16} />
                    <span>{isConnecting ? 'Łączę…' : `Wejdź na serwer${onPublic === null ? '' : ` (${onPublic}/${PUBLIC_SLOTS})`}`}</span>
                  </button>
                  <span className="mp-hint">
                    {onPublic === null ? 'Serwer nie odpowiada' : 'Otwarty dla wszystkich, tryb kreatywny, jedna wspólna hala'}
                  </span>
                  <div className="mp-divider">
                    <span>lub pokój dla znajomych</span>
                  </div>
                </>
              )}
              {halls.map((code, i) => (
                <button
                  key={code}
                  className={`${i === 0 && !ROOM_SERVER_URL ? 'btn-primary' : 'btn-secondary'} full`}
                  onClick={() => onJoinRoom(code)}
                  disabled={isConnecting || !nickname.trim()}
                >
                  Wróć do {code}
                </button>
              ))}
              {halls.length > 0 && (
                <div className="mp-divider">
                  <span>lub stwórz</span>
                </div>
              )}
              {ownCodeField}
              <button className={`${halls.length || ROOM_SERVER_URL ? 'btn-secondary' : 'btn-primary'} full`} onClick={createRoom} disabled={createDisabled}>
                <Users size={14} />
                <span>{isConnecting ? 'Łączę…' : 'Stwórz pokój'}</span>
              </button>

              <div className="mp-divider">
                <span>lub dołącz kodem</span>
              </div>

              <div className="mp-join-row">
                {joinInput}
                <button
                  className="btn-secondary"
                  onClick={() => onJoinRoom(joinTarget)}
                  disabled={isConnecting || !isValidRoomCode(joinTarget) || !nickname.trim()}
                >
                  Dołącz
                </button>
              </div>
              {joinTooShort && <span className="mp-code-hint">{ROOM_CODE_TOO_SHORT}</span>}
            </>
          )}
          <p className="mp-hint">
            Pokój: do {MAX_MULTIPLAYER_PLAYERS} graczy naraz.
            {appVersion && (
              <>
                {' '}Wersja gry: <code className="mp-version">{appVersion}</code>
              </>
            )}
          </p>
          {/* Alone the player is their own host */}
          {solo && (
            <>
              <div className="mp-section-title">Gra solo</div>
              {raceSlot}
              {carList}
            </>
          )}
        </div>
      ) : (
        <div className="mp-room">
          <div className="mp-room-bar">
            <div>
              <div className="mp-room-label">Kod pokoju</div>
              <div className="mp-room-code">{roomCode}</div>
            </div>
            <div className="mp-room-actions">
              <button
                className="btn-secondary"
                onClick={handleCopy}
                title="Link, którym wejdą znajomi"
              >
                {copied ? <Check size={13} /> : <Link2 size={13} />}
                <span>{copied ? 'Skopiowano' : 'Kopiuj link'}</span>
              </button>
              <button
                className="icon-btn danger"
                onClick={onLeaveRoom}
                title="Opuść pokój"
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>

          <div className="mp-hint">Tryb pokoju: {isNormalMode() ? 'normalny' : 'kreatywny'}{isRoomMode() && '. Po wyjściu wrócisz do swojego'}</div>
          {hallNote && <div className={hallMode === 'server' ? 'mp-hint' : 'mp-error'}>{hallNote}</div>}

          {raceSlot}
          {voiceSlot}

          {/* Connected Players */}
          <div className="mp-section-title">
            Gracze
          </div>
          <div className="mp-players-list">
            {players.map((p) => {
              const carId = p.carId ?? p.ride?.carId;
              const car = carId ? cars.find((c) => c.id === carId) : null;
              const isMe = p.peerId === localPeerId;
              const speaking = Boolean(speakingPeerIds?.has(p.peerId));
              return (
                <div
                  key={p.peerId}
                  className={`mp-player-row ${isMe ? 'me' : ''} ${speaking ? 'speaking' : ''}`}
                >
                  <span className="mp-player-name">
                    <span
                      className="mp-player-color"
                      style={{ background: playerColors[p.peerId] }}
                      title="Kolor kurtki i czapki postaci"
                    />
                    {p.isHost && <Crown size={12} className="mp-crown" />}
                    {p.nickname}
                    {speaking && <Volume2 size={12} className="mp-speaking-icon" aria-label="mówi" />}
                    {isMe && <em className="mp-me-tag">Ty</em>}
                  </span>
                  <span className="mp-player-car">{car ? `${car.label}${p.ride ? ' (pasażer)' : ''}` : 'pieszo'}</span>
                </div>
              );
            })}
          </div>

          {appVersion && (
            <div className="mp-hint">
              Wersja gry: <code className="mp-version">{appVersion}</code>
              {viaServer ? ', pokój na serwerze' : ', pokój u hosta'}
            </div>
          )}

          {carList}
        </div>
      )}
    </div>
  );
});

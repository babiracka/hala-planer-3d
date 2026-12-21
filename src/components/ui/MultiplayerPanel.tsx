import React, { useState } from 'react';
import { Car, Check, Crown, Link2, LogOut, Users, X } from 'lucide-react';
import { CATALOG, SceneObject } from '../../types';
import {
  MAX_MULTIPLAYER_PLAYERS,
  MultiplayerPlayer,
  MultiplayerStatus,
  sanitizeRoomCode,
} from '../../utils/multiplayer';

interface MultiplayerPanelProps {
  open: boolean;
  onClose: () => void;
  status: MultiplayerStatus;
  error: string | null;
  roomCode: string | null;
  initialJoinCode: string;
  nickname: string;
  onNicknameChange: (name: string) => void;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  cars: SceneObject[];
  drivingCarId: string | null;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onCopyRoomLink: () => void;
  onSelectCarToDrive: (carId: string) => void;
  onExitCar: () => void;
}

export const MultiplayerPanel: React.FC<MultiplayerPanelProps> = React.memo(({
  open,
  onClose,
  status,
  error,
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
  onExitCar,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const isConnected = status === 'connected' && roomCode !== null;
  const isConnecting = status === 'connecting';

  const handleCopy = () => {
    onCopyRoomLink();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mp-panel" role="dialog" aria-label="Multiplayer P2P">
      <div className="mp-header">
        <div className="mp-title">
          <Users size={15} />
          <span>Multiplayer P2P</span>
          {isConnected && (
            <span className="mp-pill">
              {players.length}/{MAX_MULTIPLAYER_PLAYERS}
            </span>
          )}
        </div>
        <button className="icon-btn" onClick={onClose} title="Zamknij panel">
          <X size={14} />
        </button>
      </div>

      {/* Nickname input */}
      <div className="mp-field">
        <label htmlFor="mp-nick">Twoja ksywka (etykieta nad autem)</label>
        <input
          id="mp-nick"
          type="text"
          maxLength={20}
          value={nickname}
          disabled={isConnected || isConnecting}
          onChange={(e) => onNicknameChange(e.target.value)}
          placeholder="np. DriftKing"
        />
      </div>

      {error && <div className="mp-error">{error}</div>}

      {!isConnected ? (
        <div className="mp-lobby">
          <button
            className="btn-primary full"
            onClick={onCreateRoom}
            disabled={isConnecting || !nickname.trim()}
          >
            <Users size={14} />
            <span>{isConnecting ? 'Łączenie WebRTC...' : 'Stwórz pokój (Host)'}</span>
          </button>

          <div className="mp-divider">
            <span>lub dołącz kodem</span>
          </div>

          <div className="mp-join-row">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
              placeholder="KOD POKOJU"
              maxLength={10}
              disabled={isConnecting}
            />
            <button
              className="btn-secondary"
              onClick={() => onJoinRoom(joinCode)}
              disabled={isConnecting || joinCode.length < 4 || !nickname.trim()}
            >
              Dołącz
            </button>
          </div>
          <p className="mp-hint">
            Bezpośrednie połączenie P2P (WebRTC / PeerJS) — bez serwera, do {MAX_MULTIPLAYER_PLAYERS} graczy naraz.
          </p>
        </div>
      ) : (
        <div className="mp-room">
          <div className="mp-room-bar">
            <div>
              <div className="mp-room-label">KOD POKOJU</div>
              <div className="mp-room-code">{roomCode}</div>
            </div>
            <div className="mp-room-actions">
              <button
                className="btn-secondary"
                onClick={handleCopy}
                title="Kopiuj link ?room=KOD"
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

          {/* Connected Players */}
          <div className="mp-section-title">
            Gracze w pokoju ({players.length}/{MAX_MULTIPLAYER_PLAYERS})
          </div>
          <div className="mp-players-list">
            {players.map((p) => {
              const car = p.carId ? cars.find((c) => c.id === p.carId) : null;
              const isMe = p.peerId === localPeerId;
              return (
                <div key={p.peerId} className={`mp-player-row ${isMe ? 'me' : ''}`}>
                  <span className="mp-player-name">
                    {p.isHost && <Crown size={12} className="mp-crown" />}
                    {p.nickname}
                    {isMe && <em className="mp-me-tag">(Ty)</em>}
                  </span>
                  <span className="mp-player-car">{car ? car.label : 'pieszo'}</span>
                </div>
              );
            })}
          </div>

          {/* Car Selector */}
          <div className="mp-section-title" style={{ marginTop: 10 }}>
            Wybierz wolne auto do jazdy
          </div>
          <div className="mp-car-list">
            {cars.map((car) => {
              const occupant = players.find((p) => p.carId === car.id);
              const isMine = car.id === drivingCarId || occupant?.peerId === localPeerId;
              const isTakenByOther = Boolean(occupant && occupant.peerId !== localPeerId);
              const isBroken = car.kind === 'trabant';
              return (
                <div
                  key={car.id}
                  className={`mp-car-row ${isMine ? 'mine' : ''} ${isTakenByOther ? 'taken' : ''}`}
                >
                  <div className="mp-car-info">
                    <span
                      className="mp-car-swatch"
                      style={{ background: car.color ?? CATALOG[car.kind].defaultColor }}
                    />
                    <div>
                      <div className="mp-car-name">{car.label}</div>
                      <div className="mp-car-sub">
                        {isTakenByOther
                          ? `Zajęte: ${occupant!.nickname}`
                          : isMine
                            ? 'Twoje aktywne auto'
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
                      disabled={isTakenByOther}
                      onClick={() => onSelectCarToDrive(car.id)}
                    >
                      <Car size={12} />
                      <span>{isTakenByOther ? 'Zajęte' : 'Jedź'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});

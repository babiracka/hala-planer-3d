import React from 'react';
import { Mic, MicOff, Radio, Volume2 } from 'lucide-react';
import { voiceChat, VoiceUiState } from '../../utils/voiceChat';
import './VoicePanel.css';

interface VoicePanelProps {
  voice: VoiceUiState;
  localPeerId: string | null;
}

function micStatus(voice: VoiceUiState, localSpeaking: boolean): { label: string; tone: 'off' | 'idle' | 'live' | 'talk' } {
  if (voice.mic === 'requesting') return { label: 'Czekam na zgodę…', tone: 'idle' };
  if (voice.mic !== 'live') return { label: 'Mikrofon wyłączony', tone: 'off' };
  if (!voice.transmitting) return { label: 'Wyciszony — przytrzymaj V', tone: 'idle' };
  if (localSpeaking) return { label: 'Mówisz', tone: 'talk' };
  return { label: 'Na antenie', tone: 'live' };
}

/** Voice chat controls shown inside the multiplayer panel while in a room */
export const VoicePanel: React.FC<VoicePanelProps> = ({ voice, localPeerId }) => {
  const localSpeaking = Boolean(localPeerId && voice.speaking.has(localPeerId));
  const status = micStatus(voice, localSpeaking);
  const micOn = voice.mic === 'live' || voice.mic === 'requesting';

  return (
    <div className="voice-panel">
      <div className="voice-row">
        <button
          className={micOn ? 'btn-secondary voice-mic-btn on' : 'btn-primary voice-mic-btn'}
          onClick={() => (micOn ? voiceChat.disableMic() : void voiceChat.enableMic())}
          disabled={voice.mic === 'requesting'}
        >
          {micOn ? <MicOff size={13} /> : <Mic size={13} />}
          <span>{micOn ? 'Wyłącz mikrofon' : 'Włącz mikrofon'}</span>
        </button>
        <span className={`voice-status ${status.tone}`} aria-live="polite">
          <span className="voice-dot" />
          {status.label}
        </span>
      </div>

      <label className="voice-ptt">
        <input
          type="checkbox"
          checked={voice.pushToTalk}
          onChange={(e) => voiceChat.setPushToTalk(e.target.checked)}
        />
        <span>
          Push-to-talk: mów tylko z wciśniętym <kbd>V</kbd>
        </span>
      </label>

      {!voice.audioRunning && (
        <button className="btn-secondary voice-unmute" onClick={() => voiceChat.resumeAudio()}>
          <Volume2 size={13} />
          <span>Włącz dźwięk (przeglądarka czeka na kliknięcie)</span>
        </button>
      )}

      {voice.micError && <div className="mp-error">{voice.micError}</div>}

      <p className="voice-hint">
        <Radio size={11} /> Słyszysz graczy w pobliżu: pełna głośność do 3 m, cisza od 30 m, ściany hali tłumią.
        Ktoś w widoku planu (3D/2D) słychać bez przestrzeni.
      </p>
    </div>
  );
};

interface VoiceHudChipProps {
  voice: VoiceUiState;
  localPeerId: string | null;
  inRoom: boolean;
}

/** Small always-visible mic indicator (the multiplayer panel may be closed while playing) */
export const VoiceHudChip: React.FC<VoiceHudChipProps> = ({ voice, localPeerId, inRoom }) => {
  if (!inRoom || voice.mic !== 'live') return null;
  const localSpeaking = Boolean(localPeerId && voice.speaking.has(localPeerId));
  const status = micStatus(voice, localSpeaking);
  const others = voice.speaking.size - (localSpeaking ? 1 : 0);
  return (
    <div className={`voice-hud ${status.tone}`} aria-live="polite">
      {voice.transmitting ? <Mic size={13} /> : <MicOff size={13} />}
      <span>{status.label}</span>
      {others > 0 && <span className="voice-hud-others">· mówi: {others}</span>}
    </div>
  );
};

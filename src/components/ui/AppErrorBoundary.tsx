import React from 'react';

/** Of the mode being played (mode/gameMode.ts). Not imported: this loads before the player's account brings its save */
const layoutKey = (): string => `planer_hali_3d_layout_v13${localStorage.getItem('planer_hali_tryb_v1') === 'normal' ? '_normal' : ''}`;

interface State {
  error: Error | null;
}

/** Last-resort fallback: instead of a white screen, offer a one-click reset of the saved layout. */
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App crashed:', error, info.componentStack);
  }

  private reload = () => {
    window.location.reload();
  };

  private resetLayout = () => {
    try {
      localStorage.removeItem(layoutKey());
    } catch {
      // ignore
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('layout');
    window.location.replace(url.toString());
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--panel-solid)',
          color: 'var(--text)',
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 460, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Coś się wysypało</h1>
          <p style={{ opacity: 0.8, marginBottom: 20 }}>
            Najczęściej winny jest uszkodzony zapisany układ. Odśwież stronę, a jeśli to nie pomoże,
            przywróć układ domyślny.
          </p>
          <p style={{ fontSize: 13, opacity: 0.7, marginBottom: 20, wordBreak: 'break-word' }}>
            {this.state.error.message}
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
            <button type="button" onClick={this.reload} style={buttonStyle}>
              Odśwież
            </button>
            <button type="button" onClick={this.resetLayout} style={{ ...buttonStyle, background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Przywróć układ domyślny
            </button>
          </div>
        </div>
      </div>
    );
  }
}

const buttonStyle: React.CSSProperties = {
  padding: '10px 16px',
  borderRadius: 8,
  border: 'none',
  background: 'var(--raised)',
  color: 'var(--text)',
  fontWeight: 600,
  cursor: 'pointer',
};

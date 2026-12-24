import type { Logo } from './stations';

/** Badges of the made-up petrol stations: a white disc of radius 50 around 0, 0 with a simple picture on it */
type Ctx = CanvasRenderingContext2D;

const shape = (g: Ctx, color: string, path: string) => { g.fillStyle = color; g.fill(new Path2D(path)); };
const line = (g: Ctx, color: string, width: number, path: string) => { g.strokeStyle = color; g.lineWidth = width; g.stroke(new Path2D(path)); };
const dot = (g: Ctx, color: string, x: number, y: number, rx: number, ry = rx, turn = 0) => {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
};

const DRAW: Record<Logo, (g: Ctx) => void> = {
  pigeon: (g) => {
    line(g, '#e8590c', 4, 'M-6 24V38M-13 39H0M8 24V38M1 39H14');
    shape(g, '#5c6773', 'M-44 4L-14 -4L4 22L-16 26Z');
    dot(g, '#8a97a5', 0, 8, 27, 19, -0.25);
    shape(g, '#8a97a5', 'M8 -4C8 -22 10 -36 22 -36C34 -36 35 -24 30 -14C28 -4 30 6 22 16Z');
    shape(g, '#2f9e6e', 'M10 -14C18 -8 26 -8 31 -15C29 -4 29 2 25 9C18 6 10 0 8 -4Z');
    shape(g, '#5c6773', 'M-26 6C-10 -8 6 -2 10 10C0 22 -16 22 -30 16Z');
    shape(g, '#f2b705', 'M32 -29L44 -23L31 -20Z');
    dot(g, '#ffffff', 23, -26, 5.5);
    dot(g, '#e03131', 24, -26, 3.2);
  },
  mushroom: (g) => {
    shape(g, '#f3e3c3', 'M-13 0C-10 16 -16 26 -18 36H18C16 26 10 16 13 0Z');
    shape(g, '#d9c39a', 'M-26 0H26L14 9H-14Z');
    shape(g, '#d6281f', 'M-40 2C-40 -26 -20 -40 0 -40C20 -40 40 -26 40 2Z');
    for (const [x, y, r] of [[-22, -12, 6], [-4, -26, 7], [16, -14, 7.5], [-4, -7, 4.5], [31, -5, 4]]) dot(g, '#ffffff', x, y, r);
    dot(g, '#262b31', -5, 16, 2.4);
    dot(g, '#262b31', 5, 16, 2.4);
    line(g, '#262b31', 2.4, 'M-6 23Q0 29 6 23');
  },
  toilet: (g) => {
    shape(g, '#c92a2a', 'M-20 -38H20V-10H-20Z');
    shape(g, '#e03131', 'M-34 -8H34C34 14 20 20 13 24L17 38H-17L-13 24C-20 20 -34 14 -34 -8Z');
    dot(g, '#f8d34b', 0, -8, 34, 8);
    dot(g, '#7a1414', 0, -8, 25, 4.5);
    line(g, '#f8d34b', 3, 'M0 4V20M-12 3L-6 18M12 3L6 18');
    dot(g, '#f8d34b', 12, -28, 3.5);
  },
  noughts: (g) => {
    line(g, '#343a40', 5, 'M-13 -36V36M13 -36V36M-36 -13H36M-36 13H36');
    line(g, '#e03131', 5, 'M-31 -31L-19 -19M-19 -31L-31 -19M-6 -6L6 6M6 -6L-6 6M19 19L31 31M31 19L19 31');
    g.strokeStyle = '#e8590c';
    g.lineWidth = 5;
    for (const [x, y] of [[25, -25], [-25, 25], [25, 0]]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke(); }
  },
  breakdown: (g) => {
    dot(g, '#b8bec4', -13, -30, 9);
    dot(g, '#ced4da', 2, -36, 7);
    dot(g, '#dee2e6', 14, -33, 5);
    shape(g, '#e03131', 'M-40 8L-30 4L-20 -14H12L24 4L40 8V22H-40Z');
    shape(g, '#a5d8ff', 'M-15 -9H-4V3H-22ZM1 -9H10L17 3H1Z');
    line(g, '#7a1414', 4, 'M-37 4L-22 -22');
    for (const x of [-22, 23]) { dot(g, '#212529', x, 23, 9); dot(g, '#ced4da', x, 23, 3.5); }
  },
  moth: (g) => {
    for (const s of [-1, 1]) {
      shape(g, '#a9835a', `M0 -8C${s * 14} -34 ${s * 38} -32 ${s * 42} -20C${s * 42} 0 ${s * 22} 10 0 8Z`);
      shape(g, '#c7a57c', `M0 4C${s * 20} 6 ${s * 34} 16 ${s * 26} 30C${s * 14} 36 ${s * 4} 24 0 12Z`);
      dot(g, '#5f4327', s * 25, -14, 6);
      dot(g, '#f4e4c8', s * 25, -14, 2.6);
      line(g, '#5f4327', 2.5, `M0 -20Q${s * 4} -36 ${s * 14} -40`);
    }
    dot(g, '#5f4327', 0, 4, 6, 24);
    dot(g, '#5f4327', 0, -18, 7);
  },
  cactus: (g) => {
    line(g, '#2b8a3e', 17, 'M0 26V-26');
    line(g, '#2b8a3e', 11, 'M0 10H-25V-10M0 2H25V-18');
    line(g, '#b2f2bb', 2, 'M-4 -26V16M4 -26V16');
    shape(g, '#c2622d', 'M-19 20H19L14 40H-14Z');
    for (const [x, y] of [[-6, -37], [6, -37], [0, -42], [0, -33]]) dot(g, '#f06595', x, y, 5);
    dot(g, '#ffd43b', 0, -37, 3.5);
  },
  horizon: (g) => {
    g.beginPath();
    g.arc(0, 0, 46, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#ffe8a3';
    g.fillRect(-50, -50, 100, 100);
    dot(g, '#f76707', 0, -8, 17);
    g.fillStyle = '#5c940d';
    g.fillRect(-50, -8, 100, 60);
    shape(g, '#343a40', 'M-2 -8H2L30 50H-30Z');
    line(g, '#ffffff', 3, 'M0 0V5M0 12V20M0 28V44');
  },
  wilted: (g) => {
    line(g, '#5c940d', 6, 'M-14 40C-14 0 -14 -26 8 -24C16 -23 19 -18 20 -12');
    shape(g, '#74b816', 'M-14 22C-30 22 -38 14 -40 4C-26 2 -14 8 -14 22Z');
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      if (i !== 2 && i !== 7) dot(g, i % 2 ? '#fcc419' : '#f59f00', 20 + Math.cos(a) * 13, 2 + Math.sin(a) * 13, 7.5, 4, a);
    }
    dot(g, '#6b4423', 20, 2, 8.5);
    dot(g, '#f59f00', 24, 38, 7.5, 3.5, 0.4);
    dot(g, '#fcc419', 4, 40, 7.5, 3.5, -0.3);
  },
  zenek: (g) => {
    dot(g, '#f1c7a3', 0, 6, 25, 28);
    shape(g, '#364fc7', 'M-28 -8C-28 -44 28 -44 28 -8Z');
    shape(g, '#22328a', 'M-30 -9H42C40 -2 30 -3 20 -3H-30Z');
    for (const x of [-10, 10]) dot(g, '#212529', x, 5, 3);
    shape(g, '#4a3424', 'M0 14C10 10 22 16 26 24C14 26 6 24 0 20C-6 24 -14 26 -26 24C-22 16 -10 10 0 14Z');
  },
  spanner: (g) => {
    g.rotate(Math.PI / 4);
    shape(g, '#495057', 'M-7 -14H7V22H-7Z');
    dot(g, '#495057', 0, -24, 17);
    dot(g, '#495057', 0, 27, 13);
    shape(g, '#ffffff', 'M-7 -44H7V-24L0 -19L-7 -24Z');
    dot(g, '#ffffff', 0, 28, 6);
  },
  fumes: (g) => {
    line(g, '#7048e8', 6, 'M-20 34C-34 18 -6 6 -20 -10C-28 -20 -20 -30 -16 -34M2 34C-12 18 16 6 2 -10C-6 -20 2 -30 6 -34M24 34C10 18 38 6 24 -10C16 -20 24 -30 28 -34');
  },
  cork: (g) => {
    shape(g, '#c99a5b', 'M-20 -26H20L15 34H-15Z');
    dot(g, '#dfb77d', 0, -26, 20, 7);
    dot(g, '#c99a5b', 0, 34, 15, 5);
    for (const [x, y] of [[-8, -8], [7, 0], [-3, 14], [8, 22], [-9, 26]]) dot(g, '#8f6632', x, y, 2.8);
  },
  drop: (g) => {
    shape(g, '#1971c2', 'M0 -40C14 -16 28 -4 28 12A28 28 0 0 1 -28 12C-28 -4 -14 -16 0 -40Z');
    line(g, '#a5d8ff', 5, 'M-17 12C-17 22 -11 28 -3 30');
  },
};

export function drawLogo(g: Ctx, logo: Logo, x: number, y: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, size / 100);
  g.lineCap = g.lineJoin = 'round';
  dot(g, '#ffffff', 0, 0, 50);
  DRAW[logo](g);
  g.restore();
}

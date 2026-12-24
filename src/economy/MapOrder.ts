import { soughtCar } from './orders';

/** The neighbourhood where the car of the order was seen last (m) */
const AROUND = 150;

export function drawOrder(
  ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  label: (text: string, x: number, y: number, size: number) => void
): void {
  const car = soughtCar();
  if (!car) return;
  const [x, y] = at(car.x, car.z);
  const r = Math.max(14, AROUND * zoom);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  label(`Szukany: ${car.name}`, x, y + r + 4, 13);
}

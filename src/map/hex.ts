export interface Axial { q: number; r: number }
export const HEX_RADIUS = 81.25;
export const IMAGE_WIDTH = 650;
export const IMAGE_HEIGHT = Math.sqrt(3) * HEX_RADIUS * 5;
export const DIRECTIONS: readonly Axial[] = [
  { q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 1 },
  { q: -1, r: 0 }, { q: 0, r: -1 }, { q: 1, r: -1 },
];
export const key = ({ q, r }: Axial): string => `${q},${r}`;
export function rotate(cell: Axial, degrees: number): Axial {
  let { q, r } = cell;
  for (let i = 0; i < ((degrees / 60) % 6 + 6) % 6; i++) [q, r] = [-r, q + r];
  return { q: q || 0, r: r || 0 };
}
export function toPixel({ q, r }: Axial) {
  return { x: HEX_RADIUS * 1.5 * q, y: HEX_RADIUS * Math.sqrt(3) * (r + q / 2) };
}
export const LOCAL_CELLS: readonly Axial[] = Array.from({ length: 5 }, (_, i) => i - 2)
  .flatMap(q => Array.from({ length: 5 }, (_, i) => i - 2)
    .filter(r => Math.abs(q + r) <= 2).map(r => ({ q, r })));
export const HEX_POINTS = Array.from({ length: 6 }, (_, i) => {
  const theta = i * Math.PI / 3;
  return `${HEX_RADIUS * Math.cos(theta)},${HEX_RADIUS * Math.sin(theta)}`;
}).join(' ');

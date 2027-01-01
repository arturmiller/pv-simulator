import { groundY } from './geometry';
import type { House, V3 } from './types';
import { rayBox } from './yard';

/** Maße der Tafelfläche, Höhe der Mitte über dem Boden und Drehung zum Startplatz hin */
export const BOARD = { w: 1.7, h: 1.15, mid: 1.5, yaw: -Math.PI / 4 };
/** Wo die Tafel steht, für Hinweise */
export const BOARD_AT = 'rechts vor dem Haus';
const NEAR = 2.6;

/** Fußpunkt der Bautafel: neben Gerüst und Lager, frei zugänglich */
export const boardPos = (h: House): V3 => { const x = h.L / 2 + 2; return [x, groundY(h, x), h.D / 2 + 2.9]; };
/** Punkt oder Richtung in die Achsen der Tafel drehen */
const turn = (x: number, z: number): [number, number] => { const c = Math.cos(BOARD.yaw), s = Math.sin(BOARD.yaw); return [x * c - z * s, x * s + z * c]; };

/** Entfernung entlang des Blickstrahls bis zur Tafel, sonst null */
export function boardHit(h: House, o: V3, d: V3, reach: number): number | null {
  const p = boardPos(h), [ox, oz] = turn(o[0] - p[0], o[2] - p[2]), [dx, dz] = turn(d[0], d[2]), y = BOARD.mid, H = BOARD.h / 2;
  const t = rayBox([ox, o[1] - p[1], oz], [dx, d[1], dz], { min: [-BOARD.w / 2, y - H, -0.04], max: [BOARD.w / 2, y + H, 0.04] });
  return t !== null && t <= reach ? t : null;
}
/** Steht jemand am Boden vor der Tafel? */
export const atBoard = (h: House, p: V3): boolean => { const b = boardPos(h); return Math.hypot(p[0] - b[0], p[2] - b[2]) < NEAR && Math.abs(p[1] - b[1]) < 0.8; };
/** Die Tafel versperrt den Weg */
export const boardBlocks = (h: House, x: number, z: number, r: number): boolean => { const b = boardPos(h), [a, c] = turn(x - b[0], z - b[2]); return Math.abs(a) < BOARD.w / 2 + r && Math.abs(c) < 0.05 + r; };

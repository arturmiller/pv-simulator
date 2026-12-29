import type { House } from './types';

export const MODULE_W = 1.134;
export const MODULE_H = 1.762;
export const MODULE_GAP = 0.02;
export const MODULE_WP = 440;

export const HOUSES: House[] = [
  {
    id: 'garage', name: 'Garage mit Satteldach', text: 'Eine Dachseite, gerader Boden, regelmäßige Sparren.',
    news: 'Der komplette Grundablauf', L: 6, D: 6, wallH: 2.75, pitch: 35, ovE: 0.35, ovG: 0.2, target: 8,
    sides: ['S'], sideNames: { S: 'Süddach', N: 'Norddach' }, rafterGap: 0.8, rafterJitter: 0, slopeX: 0,
    obstacles: [], wall: '#e9e2d3', tile: '#a5492f', trim: '#6b4a32', parMinutes: 45,
  },
  {
    id: 'efh', name: 'Einfamilienhaus', text: 'Zwei Gerüstlagen, und ein Kamin steht mitten im Modulfeld.',
    news: 'Zwei Gerüstlagen und Kamin', L: 10, D: 9, wallH: 5.1, pitch: 38, ovE: 0.4, ovG: 0.3, target: 16,
    sides: ['S'], sideNames: { S: 'Süddach', N: 'Norddach' }, rafterGap: 0.78, rafterJitter: 0, slopeX: 0,
    obstacles: [{ side: 'S', kind: 'chimney', u0: 1.2, u1: 1.9, v0: 2.3, v1: 3.0 }],
    wall: '#f3efe6', tile: '#54555b', trim: '#3d4a57', faultyPlug: { side: 'S', i: 6 }, parMinutes: 90,
  },
  {
    id: 'hang', name: 'Haus am Hang mit Gaube', text: 'Der Boden fällt ab, die Gaube teilt das Modulfeld.',
    news: 'Schräger Boden, geteiltes Modulfeld', L: 14, D: 9, wallH: 5.0, pitch: 40, ovE: 0.4, ovG: 0.3, target: 22,
    sides: ['S'], sideNames: { S: 'Süddach', N: 'Norddach' }, rafterGap: 0.75, rafterJitter: 0, slopeX: 0.03,
    obstacles: [{ side: 'S', kind: 'dormer', u0: -1.5, u1: 1.5, v0: 1.7, v1: 4.6 }],
    wall: '#e6d9c3', tile: '#8d3f2a', trim: '#50633f', faultyPlug: { side: 'S', i: 13 }, parMinutes: 130,
  },
  {
    id: 'altbau', name: 'Altbau', text: 'Die Sparren liegen ungleich, und die Anlage kommt auf Ost- und Westdach.',
    news: 'Ungleiche Sparren, zwei Dachseiten', L: 10.5, D: 9.6, wallH: 5.4, pitch: 45, ovE: 0.35, ovG: 0.25, target: 30,
    sides: ['S', 'N'], sideNames: { S: 'Ostdach', N: 'Westdach' }, rafterGap: 0.85, rafterJitter: 0.13, slopeX: 0.008,
    obstacles: [{ side: 'N', kind: 'chimney', u0: -2.6, u1: -1.9, v0: 4.7, v1: 5.4 }],
    wall: '#c9a98a', tile: '#7c3a2b', trim: '#5a3427', faultyPlug: { side: 'N', i: 4 }, parMinutes: 180,
  },
];

export const houseById = (id: string): House => HOUSES.find((h) => h.id === id) ?? HOUSES[0];
export const kwp = (n: number): number => (n * MODULE_WP) / 1000;
export const fmtKwp = (n: number): string => kwp(n).toFixed(1).replace('.', ',') + ' kWp';

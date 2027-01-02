/**
 * Scripts that make one file per city: `poznan` among the arguments means Poznań, without it they do Wrocław.
 * Its files are called ...-poznan instead of ...-city. Import this before reading the other arguments.
 */
import fs from 'node:fs';
import path from 'node:path';
import { TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { POZNAN_REGIONS } from './street-segments.mjs';
import { root, useRegions } from './street-tiles.mjs';

const at = process.argv.indexOf('poznan');
export const POZNAN = at > 1;
if (POZNAN) { process.argv.splice(at, 1); useRegions(...POZNAN_REGIONS); }
/** 'lamps-city.bin' -> the one of the city being made */
export const cityFile = (f) => (POZNAN ? f.replace('-city.', '-poznan.') : f);
/** Folders under public/city with its tiles */
export const FOLDERS = POZNAN ? POZNAN_REGIONS : [''];
/** North of this (m) lies Poznań, and nothing of Wrocław */
export const isPoznan = (x) => x < -136000;

const lists = FOLDERS.map((d) => JSON.parse(fs.readFileSync(path.join(root, 'public/city', d, 'index.json'), 'utf8')).rows);
/** On a tile of this city that one can enter */
export const isOpen = (x, z) => (!POZNAN || isPoznan(x)) && lists.some((rows) => rows[Math.floor(x / T)]?.includes(Math.floor(z / T)));
/** Rows of a list both cities share, those of the other city as they were. `at`: where x is found in a row */
export const withOthers = (file, rows, xOf) => {
  const old = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).filter((r) => isPoznan(xOf(r)) !== POZNAN);
  return POZNAN ? [...old, ...rows] : [...rows, ...old];
};

import type { Arrays, P2, P3 } from './kit';

/** Lettering on a wall: middle of the text, direction it reads in (x, z), height of the letters, how far it leans back (radians) */
export interface Sign { text: string; at: P3; along: P2; height: number; color: string; glow: number; tilt?: number }

export interface Model {
  near: Arrays;
  /** Height of the ground it stands on */
  ground: number;
  signs?: Sign[];
  /** Paint on level ground, drawn over it whatever the distance */
  flat?: Arrays;
}

export type LandmarkId = 'skyTower' | 'station' | 'arena' | 'olympic' | 'centennial' | 'townHall' | 'cathedral' | 'grunwaldzki'
  | 'sedesowce' | 'university' | 'renoma' | 'nfm' | 'elizabeth' | 'krucza' | 'inzynierska' | 'karmelkowa'
  | 'wroclavia' | 'magnolia' | 'pasaz' | 'dominikanska' | 'korona' | 'magnoliaDeck' | 'koronaGarage' | 'nfmPark' | 'pkpPark' | 'mill' | 'redzinski'
  | 'magdalena' | 'piasek' | 'holyCross' | 'waterTower' | 'trzonolinowiec' | 'marketHall' | 'opera' | 'nationalMuseum' | 'panorama' | 'milenijny'
  | 'michal' | 'wojciech' | 'wojewodzki' | 'swiebodzki' | 'nadodrze' | 'poczta' | 'grobla' | 'kredka' | 'zwierzyniecki' | 'afrykarium'
  | 'kartLemans' | 'kartTop1' | 'kartBuforowa' | 'kartPitlane'
  | 'airport' | 'airportTower' | 'airfieldA' | 'airfieldB' | 'airfieldC' | 'airfieldD';
export interface ModelRequest { id: LandmarkId; far: boolean }
export interface ModelReply extends ModelRequest { model: Model; ms: number }

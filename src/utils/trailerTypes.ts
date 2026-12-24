/** The kinds of trailer Bogdan can hitch. Saved layouts keep the number: add new ones at the end only */
export interface TrailerType {
  name: string;
  about: string;
  /** "zapnij ...", "odepnij ..." */
  whom: string;
  /** Solid part, centred between the axles (m) */
  w: number;
  l: number;
  /** Coupler to axles (m): the shorter, the quicker it folds when reversing */
  drawbar: number;
  /** Takes a car, over the ramps */
  cars: boolean;
  /** Height of its deck, along the trailer (z, y) */
  profile: ReadonlyArray<readonly [number, number]>;
  /** Room for furniture (m): across, along, and where it starts at the front */
  deck: { w: number; l: number; front: number };
  /** Fewest and most things on it (moving/cargo.ts) */
  items: readonly [number, number];
  /** Furniture stands this many times firmer than on the open deck */
  hold: number;
  /** Things can only fall out at the back */
  closed: boolean;
  /** Share of the full pay for a move: the easier the ride, the less */
  pay: number;
  /** What the towing car keeps of its pull and brakes, next to the car trailer */
  pull: number;
}

export const TRAILERS: readonly TrailerType[] = [
  {
    name: 'Laweta', about: 'otwarta, najlepiej płatna, wozi też auta', whom: 'lawetę',
    w: 2.4, l: 5.4, drawbar: 4.2, cars: true, profile: [[-2.6, 0.5], [-2.25, 0.61], [-2, 0.66], [-1.5, 0.76], [-1.2, 0.8], [2.7, 0.8]],
    deck: { w: 2.1, l: 5.25, front: 2.65 }, items: [5, 8], hold: 1, closed: false, pay: 1, pull: 1,
  },
  {
    name: 'Burtowa', about: 'niskie burty trzymają meble', whom: 'przyczepę',
    w: 2.2, l: 4.5, drawbar: 3.7, cars: false, profile: [[-2.25, 0.62], [2.25, 0.62]],
    deck: { w: 2.06, l: 4.34, front: 2.17 }, items: [5, 7], hold: 1.7, closed: false, pay: 0.85, pull: 1.03,
  },
  {
    name: 'Kontener', about: 'ciężki, prawie nic nie wypada', whom: 'przyczepę',
    w: 2.3, l: 5, drawbar: 4.1, cars: false, profile: [[-2.5, 0.6], [2.5, 0.6]],
    deck: { w: 2.1, l: 4.8, front: 2.4 }, items: [5, 8], hold: 3.5, closed: true, pay: 0.65, pull: 0.86,
  },
  {
    name: 'Lekka', about: 'mała i zwinna, na kilka rzeczy', whom: 'przyczepkę',
    w: 1.7, l: 2.8, drawbar: 2.8, cars: false, profile: [[-1.4, 0.52], [1.4, 0.52]],
    deck: { w: 1.56, l: 2.66, front: 1.33 }, items: [3, 4], hold: 1.2, closed: false, pay: 0.6, pull: 1.15,
  },
];

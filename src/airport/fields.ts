/** The airfield is too long for one model: stretches of it along the runway (m), each loaded as one gets near */
export const FIELDS = [
  { id: 'airfieldA', from: -440, to: 380 }, { id: 'airfieldB', from: 380, to: 1200 },
  { id: 'airfieldC', from: 1200, to: 2020 }, { id: 'airfieldD', from: 2020, to: 2830 },
] as const;

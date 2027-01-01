/** Plants drawn by plants/models.ts. Numbers only: the tile worker reads this file */
export const TREE = { oak: 0, ash: 1, birch: 2, pine: 3, spruce: 4, bush: 5 } as const;
export const TREE_KINDS = 6;
/** Numbers per tree in TileResult.trees: x, y, z (m from the tile's centre), height (m), kind */
export const TREE_SIZE = 5;

/** What covers the ground, in cells of COVER_CELL metres: TileResult.cover. 1 to 4 are CROP of greenery.ts */
export const COVER = { lawn: 0, cereal: 1, rape: 2, corn: 3, meadow: 4, wood: 5 } as const;
export const COVER_CELL = 4;
export const COVER_N = 125;

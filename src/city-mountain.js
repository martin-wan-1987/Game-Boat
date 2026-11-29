// Mean sea level is zero. All wall, tide and terrain queries use this world datum.
export const TERRACE_Y = 180;
export const TOWN_RELIEF = .24;
export const wallHeight = level => 8 + 2.5 * level;
export const wallCrown = level => TERRACE_Y + wallHeight(level);

/** The one place the game's name lives. */
export const GAME_NAME = 'The Simulation';

/** Houston, Texas. Drives the sun path. */
export const DEFAULT_LATITUDE = 29.76;

/**
 * The look: a polished game world rather than a photograph. Light stays physical;
 * surfaces are cleaner and colors richer than life.
 */
export const STYLE = {
  saturation: 1.32,
  contrast: 0.5,
  /** Share of real-world stains and unevenness kept on surfaces. */
  wear: 0.4,
  /** Share of fine surface relief kept. */
  relief: 0.6,
  /** Share of color kept in light that bounces around indoors. Eyes tune out most of the tan a wood floor throws. */
  bounceColor: 0.6,
  /** How far lamp light is pulled from orange toward white. */
  softLamp: 0.5,
  /** How far low sunlight is pulled from deep orange toward white. */
  softSun: 0.42,
};

import { DEFAULT_LATITUDE } from '../config';

const RAD = Math.PI / 180;

/** World clock. Simulation only: nothing in here knows about rendering. */
export class WorldClock {
  /** Local solar hour, 0 to 24. */
  hour = 16.6;
  /** Day of the year. 100 is about April 10. */
  day = 100;
  /** Game hours per real second. 0 holds the light still. */
  speed = 0;
  latitude = DEFAULT_LATITUDE;

  tick(dt: number): void {
    if (this.speed === 0) return;
    this.hour += dt * this.speed;
    while (this.hour >= 24) {
      this.hour -= 24;
      this.day = (this.day % 365) + 1;
    }
  }

  /** Unit vector toward the sun. X east, Y up, Z south. */
  sun(): [number, number, number] {
    return sunDirection(this.hour, this.day, this.latitude);
  }
}

export function sunDirection(hour: number, day: number, latitude: number): [number, number, number] {
  const decl = 23.44 * RAD * Math.sin(((2 * Math.PI) / 365) * (day - 81));
  const lat = latitude * RAD;
  const H = (hour - 12) * 15 * RAD;
  const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  const east = -Math.cos(decl) * Math.sin(H);
  const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(H);
  return [east, up, -north];
}

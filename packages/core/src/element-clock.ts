/** Longer than the time that an element takes to change its position while it plays. */
const MAX_READING_AGE_SECONDS = 0.15;

/**
 * Tells where a media element is between two changes of its position. Firefox only changes it about
 * every 40 ms.
 */
export class ElementClock {
  private lastSeconds: number | null = null;
  private readings: { contextTime: number; leadSeconds: number }[] = [];

  /** Has to be called after seeking, with the position that the element gives. */
  reset(elementSeconds: number): void {
    this.lastSeconds = elementSeconds;
    this.readings = [];
  }

  /** Has to be called often. Returns the position of the element at that time of the context. */
  read(elementSeconds: number, contextTime: number): number {
    if (elementSeconds !== this.lastSeconds) {
      this.lastSeconds = elementSeconds;
      this.readings.push({ contextTime, leadSeconds: elementSeconds - contextTime });
    }
    // Without recent changes, the element is waiting for its audio.
    this.readings = this.readings.filter(
      (reading) => contextTime - reading.contextTime < MAX_READING_AGE_SECONDS,
    );
    if (this.readings.length === 0) return elementSeconds;
    // A position can be read late, but never early, so the largest lead is the closest one.
    return contextTime + Math.max(...this.readings.map(({ leadSeconds }) => leadSeconds));
  }
}

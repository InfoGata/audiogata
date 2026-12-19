import type { Track } from "../../plugintypes";

/**
 * Plugin tracks carry opaque api ids and sources the model would have to copy
 * back verbatim, so it only ever sees short refs that resolve to them here.
 */
export class ChatRefs {
  private tracks = new Map<string, Track>();
  private next = 1;

  addTrack(track: Track): string {
    const id = `t${this.next++}`;
    this.tracks.set(id, track);
    return id;
  }

  getTrack(id: string): Track | undefined {
    return this.tracks.get(id);
  }

  clear() {
    this.tracks.clear();
    this.next = 1;
  }
}

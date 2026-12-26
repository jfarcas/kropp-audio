import type { ClipSegment } from './clip';
import { getDecodedAudio } from './media-audio';

/** The audio of a segment for a channel of its clip. A mono source sounds in all of them. */
export function getSegmentSamples(
  segment: ClipSegment,
  channel: number,
): Float32Array<ArrayBuffer> {
  const { startSample, endSample } = segment;
  const source = getDecodedAudio(segment.source);
  const sourceChannel = Math.min(channel, source.numberOfChannels - 1);
  return source.getChannelData(sourceChannel).subarray(startSample, endSample);
}

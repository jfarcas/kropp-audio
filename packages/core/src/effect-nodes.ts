import { type Curve, getCurveValue } from './curve';
import type { EffectType } from './effects';
import type { EffectSound } from './track-sound';

const LOW_BAND_HZ = 300;
const HIGH_BAND_HZ = 3000;

/** With these values, which only last until the audio starts, it raises its gain at once. */
const OPEN_COMPRESSOR = { attack: 1, release: 0 };
/** What a compressor needs to forget its initial state, in which it lowers all the audio. */
const COMPRESSOR_PREPARATION_SECONDS = 0.1;

export interface EffectNodes {
  input: AudioNode;
  output: AudioNode;
  /** In the order of `EffectSound.values`. */
  params: AudioParam[];
  /** The node already smooths what its parameters change, and needs all of them at once. */
  changesAtOnce?: boolean;
}

/** How much later than its input an effect sounds. */
export function getEffectLatency(type: EffectType, sampleRate: number): number {
  if (type !== 'compressor') return 0;
  // The specification sets a look-ahead of 6 ms, which the browsers round down to whole samples.
  return Math.floor(Math.fround(0.006) * sampleRate) / sampleRate;
}

/** How long before its first audio an effect has to be created. */
export function getPreparationSeconds(type: EffectType): number {
  return type === 'compressor' ? COMPRESSOR_PREPARATION_SECONDS : 0;
}

/** How much previous audio an effect needs to sound as if it had processed all of it. */
export function getWarmUpSeconds({ type, values }: EffectSound): number {
  switch (type) {
    case 'eq':
      return 0.1;
    case 'compressor': {
      const [attack, release] = values.slice(2, 4).map((curve) => getCurveValue(curve, 0));
      return 0.1 + 10 * attack + 2 * release;
    }
    default:
      return 0;
  }
}

export function createEffectNodes(
  { type, values }: EffectSound,
  context: BaseAudioContext,
): EffectNodes {
  switch (type) {
    case 'eq':
      return createEqualizer(context);
    case 'compressor':
      return createCompressor(values, context);
    case 'pan': {
      const gain = context.createGain();
      const panner = createPanner(context);
      gain.connect(panner);
      return { input: gain, output: panner, params: [gain.gain, panner.pan] };
    }
    default: {
      const gain = context.createGain();
      return { input: gain, output: gain, params: [gain.gain] };
    }
  }
}

export function createPanner(context: BaseAudioContext): StereoPannerNode {
  const panner = context.createStereoPanner();
  // With the default configuration, a centred mono track loses 3 dB.
  panner.channelCount = 2;
  panner.channelCountMode = 'explicit';
  return panner;
}

function createEqualizer(context: BaseAudioContext): EffectNodes {
  const createFilter = (options: BiquadFilterOptions) => new BiquadFilterNode(context, options);
  const low = createFilter({ type: 'lowshelf', frequency: LOW_BAND_HZ });
  const mid = createFilter({
    type: 'peaking',
    frequency: Math.sqrt(LOW_BAND_HZ * HIGH_BAND_HZ),
    Q: Math.sqrt(LOW_BAND_HZ * HIGH_BAND_HZ) / (HIGH_BAND_HZ - LOW_BAND_HZ),
  });
  const high = createFilter({ type: 'highshelf', frequency: HIGH_BAND_HZ });
  low.connect(mid).connect(high);
  return { input: low, output: high, params: [low.gain, mid.gain, high.gain] };
}

function createCompressor(values: readonly Curve[], context: BaseAudioContext): EffectNodes {
  const [threshold, ratio, , , gain] = values.map((curve) => getCurveValue(curve, 0));
  const compressor = new DynamicsCompressorNode(context, {
    threshold,
    ratio,
    knee: 0,
    ...OPEN_COMPRESSOR,
  });
  const compensation = new GainNode(context, { gain });
  // The compressor applies its parameters once per block, so its gain is compensated in the same one.
  compensation.gain.automationRate = 'k-rate';
  compressor.connect(compensation);

  // Without a source, the browser does not run the node.
  const silence = context.createBufferSource();
  silence.buffer = new AudioBuffer({
    length: Math.ceil(COMPRESSOR_PREPARATION_SECONDS * context.sampleRate),
    sampleRate: context.sampleRate,
  });
  silence.connect(compressor);
  silence.start();

  return {
    input: compressor,
    output: compensation,
    params: [
      compressor.threshold,
      compressor.ratio,
      compressor.attack,
      compressor.release,
      compensation.gain,
    ],
    changesAtOnce: true,
  };
}

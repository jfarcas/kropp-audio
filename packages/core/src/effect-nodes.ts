import { type Curve, getCurveValue } from './curve';
import type { EffectType } from './effects';
import { type EffectSound, getMakeupCompensation } from './track-sound';

const LOW_BAND_HZ = 300;
const HIGH_BAND_HZ = 3000;

/** With these values, which only last until the audio starts, it raises its gain at once. */
const OPEN_COMPRESSOR = { attack: 1, release: 0 };
/** What a compressor needs to forget its initial state, in which it lowers all the audio. */
const COMPRESSOR_PREPARATION_SECONDS = 0.1;

/**
 * Some browsers raise the high tones before the compressor measures the level, and lower them after
 * it, with four filters of one zero and one pole each. These are the values that they use.
 */
const EMPHASIS_STAGES = [1, 2, 4, 8].map((divisor) => ({
  zeroHz: (15000 / divisor) * (1 - 4.4 / 20),
  poleHz: 15000 / divisor / (1 - 4.4 / 20),
}));

let emphasisMeasurement: Promise<boolean> | null = null;
let compressorHasEmphasis = false;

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

/**
 * Finds out how the compressor of the browser works, only the first time. The effects have to be
 * created after it ends.
 */
export async function measureCompressor(): Promise<void> {
  emphasisMeasurement ??= measureEmphasis();
  compressorHasEmphasis = await emphasisMeasurement;
}

/** With emphasis, the compressor lowers a high tone although it is under the threshold. */
async function measureEmphasis(): Promise<boolean> {
  const sampleRate = 44100;
  const amplitude = 0.09;
  const threshold = -20;
  const ratio = 20;
  const context = new OfflineAudioContext(1, 0.05 * sampleRate, sampleRate);
  const tone = new OscillatorNode(context, { frequency: 12000 });
  const compressor = new DynamicsCompressorNode(context, {
    threshold,
    ratio,
    knee: 0,
    attack: 0,
    release: 0.01,
  });
  tone.connect(new GainNode(context, { gain: amplitude })).connect(compressor);
  compressor.connect(context.destination);
  tone.start();

  const samples = (await context.startRendering()).getChannelData(0);
  const peak = Math.max(...samples.subarray(-0.01 * sampleRate));
  // Without emphasis it is almost the same as the amplitude, and with it, less than a third.
  return peak * getMakeupCompensation(threshold, ratio) < amplitude / 2;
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

/** Keeps working the nodes that only run while they get audio. */
export function createSilence(context: BaseAudioContext, seconds: number): AudioBufferSourceNode {
  const { sampleRate } = context;
  const samples = new Float32Array(Math.ceil(seconds * sampleRate));
  const buffer = new AudioBuffer({ length: samples.length, sampleRate });
  // A buffer that has never been written can count as no audio.
  buffer.copyToChannel(samples, 0);
  return new AudioBufferSourceNode(context, { buffer });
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

  // Without audio, the browser does not run the node.
  const silence = createSilence(context, COMPRESSOR_PREPARATION_SECONDS);
  silence.connect(compressor);
  silence.start();
  // With another number of channels, the node would start again from its initial state.
  compressor.channelCountMode = 'explicit';

  let input: AudioNode = compressor;
  if (compressorHasEmphasis) {
    const { emphasis, deemphasis } = createEmphasisFilters(context);
    deemphasis.connect(compressor).connect(emphasis).connect(compensation);
    input = deemphasis;
  } else {
    compressor.connect(compensation);
  }

  return {
    input,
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

/** Around the compressor, `deemphasis` before it and `emphasis` after it cancel its own filters. */
function createEmphasisFilters(context: BaseAudioContext) {
  // The coefficients of a filter with a zero or a pole in each frequency, and 0 dB at 0 Hz.
  const getCoefficients = (frequencies: number[]) => {
    let coefficients = [1];
    for (const frequency of frequencies) {
      const root = Math.exp((-2 * Math.PI * frequency) / context.sampleRate);
      const delayed = [0, ...coefficients];
      coefficients = delayed.map((v, i) => ((coefficients[i] ?? 0) - root * v) / (1 - root));
    }
    return coefficients;
  };
  const zeros = getCoefficients(EMPHASIS_STAGES.map(({ zeroHz }) => zeroHz));
  const poles = getCoefficients(EMPHASIS_STAGES.map(({ poleHz }) => poleHz));
  return {
    emphasis: new IIRFilterNode(context, { feedforward: zeros, feedback: poles }),
    deemphasis: new IIRFilterNode(context, { feedforward: poles, feedback: zeros }),
  };
}

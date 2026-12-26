/** A stretch of a curve, which ends where the next one starts. */
interface CurvePiece {
  startMs: number;
  shape: 'constant' | 'linear' | 'curved';
  valueAt: (timeMs: number) => number;
}

/**
 * A value that changes along the time of a clip. The first piece starts at minus infinity and the
 * last one has no end. Both are constant.
 */
export type Curve = readonly CurvePiece[];

export function constantCurve(value: number): Curve {
  return [constantPiece(Number.NEGATIVE_INFINITY, value)];
}

export function constantPiece(startMs: number, value: number): CurvePiece {
  return { startMs, shape: 'constant', valueAt: () => value };
}

/** At the time where a piece starts, the value is the one of that piece. */
export function getCurveValue(curve: Curve, timeMs: number): number {
  return getPieceAt(curve, timeMs).valueAt(timeMs);
}

export function isConstant(curve: Curve): boolean {
  const value = getCurveValue(curve, 0);
  return curve.every((piece) => piece.shape === 'constant' && piece.valueAt(0) === value);
}

export function multiplyCurves(curves: readonly Curve[]): Curve {
  const starts = new Set(curves.flatMap((curve) => curve.map(({ startMs }) => startMs)));
  return [...starts]
    .sort((a, b) => a - b)
    .map((startMs) => {
      const pieces = curves.map((curve) => getPieceAt(curve, startMs));
      const changing = pieces.filter(({ shape }) => shape !== 'constant');
      const valueAt = (timeMs: number) =>
        pieces.reduce((product, piece) => product * piece.valueAt(timeMs), 1);
      if (changing.length === 0) return constantPiece(startMs, valueAt(startMs));
      return { startMs, shape: changing.length === 1 ? changing[0].shape : 'curved', valueAt };
    });
}

export function mapCurve(curve: Curve, convert: (value: number) => number): Curve {
  return curve.map(({ startMs, shape, valueAt }) =>
    shape === 'constant'
      ? constantPiece(startMs, convert(valueAt(startMs)))
      : { startMs, shape: 'curved', valueAt: (timeMs) => convert(valueAt(timeMs)) },
  );
}

function getPieceAt(curve: Curve, timeMs: number): CurvePiece {
  let low = 0;
  let high = curve.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (curve[middle].startMs <= timeMs) low = middle;
    else high = middle - 1;
  }
  return curve[low];
}

export interface RegionStyle {
  fillColor: string;
  borderColor: string;
  borderWidth: number;
  handleColor: string;
  handleWidth: number;
  handleMinHeight: number;
  focusColor: string;
  focusWidth: number;
}

export interface RegionDrawInfo {
  id: string;
  startMs: number;
  endMs: number;
  isSelected: boolean;
  /** The keyboard is on this region. */
  isFocused?: boolean;
  type: 'selection' | 'marker' | 'loop';
  /** Written next to the line of a marker. */
  label?: string;
}

const LABEL_FONT_SIZE = 11;
/** At the bottom of the lane, below the automation lines and away from the fade handles. */
const LABEL_HEIGHT = 15;
const LABEL_PADDING = 5;
/** Between a name that has been cut and the next marker. */
const LABEL_GAP = 2;
const LABEL_COLOR = '#ffffff';
const LABEL_BACKGROUND_COLOR = 'rgba(0, 0, 0, 0.8)';

const DEFAULT_STYLE: RegionStyle = {
  fillColor: 'rgba(255, 180, 0, 0.3)',
  borderColor: 'rgba(255, 180, 0, 0.8)',
  borderWidth: 2,
  handleColor: '#ffffff',
  handleWidth: 6,
  handleMinHeight: 20,
  focusColor: '#ffffff',
  focusWidth: 3,
};

const DEFAULT_MULTI_STYLE: RegionStyle = {
  fillColor: 'rgba(0, 180, 255, 0.3)',
  borderColor: 'rgba(0, 180, 255, 0.8)',
  borderWidth: 2,
  handleColor: '#ffffff',
  handleWidth: 6,
  handleMinHeight: 20,
  focusColor: '#ffffff',
  focusWidth: 3,
};

export class RegionOverlay {
  private style: RegionStyle;
  private multiSelectStyle: RegionStyle;

  constructor(options?: { style?: Partial<RegionStyle>; multiSelectStyle?: Partial<RegionStyle> }) {
    this.style = { ...DEFAULT_STYLE, ...options?.style };
    this.multiSelectStyle = { ...DEFAULT_MULTI_STYLE, ...options?.multiSelectStyle };
  }

  drawRegions(
    ctx: CanvasRenderingContext2D,
    regions: RegionDrawInfo[],
    width: number,
    height: number,
    durationMs: number,
    scrollMs: number,
    zoom: number,
  ): void {
    if (durationMs <= 0 || regions.length === 0) return;

    const pixelsPerMs = zoom / 1000;
    const isMultiContext =
      regions.filter((region) => region.isSelected && region.type === 'selection').length > 1;

    for (const region of regions) {
      if (region.type === 'marker') continue;

      const startX = (region.startMs - scrollMs) * pixelsPerMs;
      const endX = (region.endMs - scrollMs) * pixelsPerMs;

      if (endX < 0 || startX > width) continue;

      const clampedStartX = Math.max(0, startX);
      const clampedEndX = Math.min(width, endX);
      const regionWidth = clampedEndX - clampedStartX;

      if (regionWidth <= 0) continue;

      this.drawRegion(ctx, region, clampedStartX, regionWidth, height, isMultiContext);
    }

    const markers = regions
      .filter((region) => region.type === 'marker')
      .map((region) => ({ region, x: (region.startMs - scrollMs) * pixelsPerMs }))
      .sort((a, b) => a.x - b.x);
    this.drawMarkerLabels(ctx, markers, width, height);
    for (const { region, x } of markers) {
      if (x >= 0 && x <= width) this.drawRegion(ctx, region, x, 0, height, false);
    }
  }

  /** Each name is cut before the next marker, or hidden if it does not fit at all. */
  private drawMarkerLabels(
    ctx: CanvasRenderingContext2D,
    markers: { region: RegionDrawInfo; x: number }[],
    width: number,
    height: number,
  ): void {
    ctx.font = `${LABEL_FONT_SIZE}px sans-serif`;
    ctx.textBaseline = 'middle';
    markers.forEach(({ region, x }, index) => {
      if (!region.label || x > width) return;

      const next = markers.slice(index + 1).find((marker) => marker.region.label || marker.x > x);
      const labelX = x + this.style.borderWidth;
      const maxWidth = (next?.x ?? Number.POSITIVE_INFINITY) - LABEL_GAP - labelX;
      const text = fitText(ctx, region.label, maxWidth - 2 * LABEL_PADDING);
      if (text === '') return;

      const labelWidth = ctx.measureText(text).width + 2 * LABEL_PADDING;
      const labelY = height - LABEL_HEIGHT;
      ctx.fillStyle = LABEL_BACKGROUND_COLOR;
      ctx.fillRect(labelX, labelY, labelWidth, LABEL_HEIGHT);
      ctx.fillStyle = LABEL_COLOR;
      ctx.fillText(text, labelX + LABEL_PADDING, labelY + LABEL_HEIGHT / 2);
    });
  }

  drawRegion(
    ctx: CanvasRenderingContext2D,
    region: RegionDrawInfo,
    x: number,
    width: number,
    height: number,
    isMultiContext: boolean,
  ): void {
    const style = isMultiContext ? this.multiSelectStyle : this.style;

    if (region.type === 'marker') {
      ctx.fillStyle = style.borderColor;
      ctx.fillRect(x, 0, style.borderWidth, height);
      if (region.isFocused) this.drawFocus(ctx, x, style.borderWidth, height);
      return;
    }

    ctx.fillStyle = style.fillColor;
    ctx.fillRect(x, 0, width, height);

    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.borderWidth;
    ctx.strokeRect(x, 0, width, height);

    const handleHeight = Math.max(style.handleMinHeight, height * 0.3);

    ctx.fillStyle = style.handleColor;
    ctx.fillRect(x, (height - handleHeight) / 2, style.handleWidth, handleHeight);
    ctx.fillRect(
      x + width - style.handleWidth,
      (height - handleHeight) / 2,
      style.handleWidth,
      handleHeight,
    );
    if (region.isFocused) this.drawFocus(ctx, x, width, height);
  }

  /** Around the region, so that it also shows on a marker. */
  private drawFocus(ctx: CanvasRenderingContext2D, x: number, width: number, height: number): void {
    const { focusColor, focusWidth } = this.style;
    ctx.strokeStyle = focusColor;
    ctx.lineWidth = focusWidth;
    ctx.strokeRect(x - focusWidth / 2, focusWidth / 2, width + focusWidth, height - focusWidth);
  }

  hitTestHandle(
    x: number,
    _y: number,
    regions: RegionDrawInfo[],
    _width: number,
    _height: number,
    durationMs: number,
    scrollMs: number,
    zoom: number,
  ): { regionId: string; handle: 'left' | 'right' | 'body' } | null {
    if (durationMs <= 0 || regions.length === 0) return null;

    const pixelsPerMs = zoom / 1000;

    for (let i = regions.length - 1; i >= 0; i--) {
      const region = regions[i];
      const startX = (region.startMs - scrollMs) * pixelsPerMs;
      const endX = (region.endMs - scrollMs) * pixelsPerMs;
      const regionWidth = endX - startX;

      if (regionWidth <= 0) continue;

      if (x >= startX - this.style.handleWidth && x <= startX + this.style.handleWidth) {
        return { regionId: region.id, handle: 'left' };
      }

      if (x >= endX - this.style.handleWidth && x <= endX + this.style.handleWidth) {
        return { regionId: region.id, handle: 'right' };
      }

      if (x >= startX && x <= endX) {
        return { regionId: region.id, handle: 'body' };
      }
    }

    return null;
  }
}

/** Cuts the end of a text that is wider than `maxWidth`. Returns '' if no letter fits. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const letters = Array.from(text);
  while (letters.length > 1) {
    letters.pop();
    const cut = `${letters.join('').trimEnd()}…`;
    if (ctx.measureText(cut).width <= maxWidth) return cut;
  }
  return '';
}

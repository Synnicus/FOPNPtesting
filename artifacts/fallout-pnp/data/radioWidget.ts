export interface RadioWidgetPosition {
  x: number;
  y: number;
}

export interface RadioWidgetBounds {
  width: number;
  height: number;
  minTop?: number;
}

export const RADIO_WIDGET_SIZE = 44;
export const RADIO_WIDGET_MARGIN = 8;

export function clampRadioWidgetPosition(
  position: RadioWidgetPosition,
  bounds: RadioWidgetBounds,
): RadioWidgetPosition {
  const minX = RADIO_WIDGET_MARGIN;
  const maxX = Math.max(minX, bounds.width - RADIO_WIDGET_SIZE - RADIO_WIDGET_MARGIN);
  const minY = Math.max(RADIO_WIDGET_MARGIN, bounds.minTop ?? RADIO_WIDGET_MARGIN);
  const maxY = Math.max(minY, bounds.height - RADIO_WIDGET_SIZE - RADIO_WIDGET_MARGIN);
  return {
    x: Math.min(maxX, Math.max(minX, Number.isFinite(position.x) ? position.x : minX)),
    y: Math.min(maxY, Math.max(minY, Number.isFinite(position.y) ? position.y : minY)),
  };
}

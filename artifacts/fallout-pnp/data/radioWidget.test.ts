import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampRadioWidgetPosition,
  RADIO_WIDGET_MARGIN,
  RADIO_WIDGET_SIZE,
} from './radioWidget.ts';

test('minimized radio widget remains clamped inside the viewport', () => {
  assert.deepEqual(
    clampRadioWidgetPosition({ x: 900, y: 900 }, { width: 400, height: 720, minTop: 32 }),
    { x: 400 - RADIO_WIDGET_SIZE - RADIO_WIDGET_MARGIN, y: 720 - RADIO_WIDGET_SIZE - RADIO_WIDGET_MARGIN },
  );
  assert.deepEqual(
    clampRadioWidgetPosition({ x: -100, y: -100 }, { width: 400, height: 720, minTop: 32 }),
    { x: RADIO_WIDGET_MARGIN, y: 32 },
  );
});

test('minimized radio widget stays safe when the viewport is smaller than its bounds', () => {
  const position = clampRadioWidgetPosition(
    { x: 100, y: 100 },
    { width: 44, height: 40, minTop: 56 },
  );
  assert.deepEqual(position, { x: RADIO_WIDGET_MARGIN, y: 56 });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withInstrumentalBreaks } from '../src/lyrics.ts';

function breaks(times, text = 'one two', offset = 0) {
  const rows = times.map((start, i) => {
    const end = times[i+1] ?? start + .001;
    return { start, end, pt: { start, end, text } };
  });
  const timeline = withInstrumentalBreaks(rows, offset);
  assert.deepEqual(timeline.filter(row => !row.instrumental), rows);
  return timeline.filter(row => row.instrumental).map(row => [row.start, row.end]);
}
test('intros respect sync adjustments and skip sub-second flashes', () => {
  assert.deepEqual(breaks([]), []);
  assert.deepEqual(breaks([.5, 3, 6]), []);
  assert.deepEqual(breaks([6, 9, 12], undefined, 200), [[-.2, 6]]);
});
test('infer only long breaks relative to the surrounding pace and line length', () => {
  assert.deepEqual(breaks([0, 2, 4, 20, 22, 24]), [[8, 20]]);
  assert.deepEqual(breaks([0, 2, 4, 13, 15, 17]), []);
  assert.deepEqual(breaks([0, 6, 12, 28, 34, 40]), []);
  assert.deepEqual(breaks([0, 3, 6, 16, 19], 'one two three four five six seven eight nine ten'), []);
});

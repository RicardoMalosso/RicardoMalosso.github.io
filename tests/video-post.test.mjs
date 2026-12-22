import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc } from '../src/lrclib.ts';
import { alignLyrics, activeRow } from '../src/lyrics.ts';

test('video tracks honor silent gaps and closing timestamps without blank transcript rows', () => {
  const track = '[00:01.123]Oi\n[00:03.000]\n[00:08.000]Tchau\n[00:10.500]';
  const pt = parseLrc(track, true);
  const en = parseLrc(track.replace('Oi', 'Hi').replace('Tchau', 'Bye'), true);
  const rows = alignLyrics(pt, en);
  assert.equal(rows.length, 2);
  assert.equal(activeRow(rows, 1.123), 0);
  assert.equal(activeRow(rows, 3), -1);
  assert.equal(activeRow(rows, 8), 1);
  assert.equal(activeRow(rows, 10.5), -1);
  assert.equal(parseLrc(track)[0].end, 8);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArtistCandidates, scoreLyricCandidate } from '../src/library/lyrics-match';

test('scoreLyricCandidate rejects completely unrelated song returned by fuzzy search', () => {
  const score = scoreLyricCandidate({
    candidateTitle: 'Unrelated Song',
    candidateArtist: 'Random Artist',
    candidateDurationSec: 210,
    hasSynced: true,
    targetCleanTitle: '晴天',
    artistCandidates: buildArtistCandidates('周杰伦'),
    targetDurationSec: 269,
    strictTitleOnly: false,
  });
  assert.equal(score, -1);
});

test('scoreLyricCandidate rejects short-title substring false positives', () => {
  const score = scoreLyricCandidate({
    candidateTitle: 'Love Story (Taylor’s Version)',
    candidateArtist: 'Taylor Swift',
    candidateDurationSec: 235,
    hasSynced: true,
    targetCleanTitle: 'Love',
    artistCandidates: buildArtistCandidates('Keyshia Cole'),
    targetDurationSec: 255,
    strictTitleOnly: false,
  });
  assert.equal(score, -1);
});

test('scoreLyricCandidate accepts exact title and artist match with close duration', () => {
  const score = scoreLyricCandidate({
    candidateTitle: '追逐水星',
    candidateArtist: '辛辛君',
    candidateDurationSec: 212,
    hasSynced: true,
    targetCleanTitle: '追逐水星',
    artistCandidates: buildArtistCandidates('辛辛君'),
    targetDurationSec: 211,
    strictTitleOnly: false,
  });
  assert.ok(score >= 65);
});

test('scoreLyricCandidate matches Traditional Chinese track against Simplified Chinese lyrics', () => {
  const score = scoreLyricCandidate({
    candidateTitle: '修炼爱情',
    candidateArtist: '林俊杰',
    candidateDurationSec: 287,
    hasSynced: true,
    targetCleanTitle: '修煉愛情',
    artistCandidates: buildArtistCandidates('林俊傑'),
    targetDurationSec: 287,
    strictTitleOnly: false,
  });
  assert.ok(score >= 90);
});

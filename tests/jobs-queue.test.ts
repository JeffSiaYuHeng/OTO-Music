import test from 'node:test';
import assert from 'node:assert/strict';

// Prevent real disk persistence or spawning yt-dlp during unit tests
process.env.OTO_DISABLE_QUEUE_PERSIST = '1';
process.env.MAX_CONCURRENT_DOWNLOADS = '0';

import {
  normalizeQueryKey,
  enqueueDownloadWithStatus,
  prioritizeTask,
  cancelTask,
  retryTask,
  listTasks,
  _resetQueueForTests,
} from '../src/download/jobs';
import { scoreCandidate } from '../src/download/candidates';

test('scoreCandidate prefers official audio with matching duration over cover/preview', () => {
  const query = 'Jay Chou - 晴天';
  const official = scoreCandidate(
    {
      id: '1',
      title: '晴天',
      uploader: 'Jay Chou - Topic',
      duration: 269,
      thumbnail: '',
      url: 'https://www.youtube.com/watch?v=1',
      source: 'youtube',
    },
    query,
    269,
  );
  const cover = scoreCandidate(
    {
      id: '2',
      title: '晴天 (Acoustic Cover 翻唱)',
      uploader: 'Random Cover Channel',
      duration: 260,
      thumbnail: '',
      url: 'https://www.youtube.com/watch?v=2',
      source: 'youtube',
    },
    query,
    269,
  );
  const preview = scoreCandidate(
    {
      id: '3',
      title: 'Jay Chou - 晴天',
      uploader: 'SoundCloud User',
      duration: 30,
      thumbnail: '',
      url: 'https://soundcloud.com/x/y',
      source: 'soundcloud',
    },
    query,
    269,
  );

  assert.ok(official > cover, `expected official (${official}) > cover (${cover})`);
  assert.ok(official >= 52, `expected official (${official}) >= 52`);
  assert.ok(preview < 20, `expected 30s preview (${preview}) < 20`);
});

test('normalizeQueryKey strips YouTube tracking params and whitespace', () => {
  assert.equal(
    normalizeQueryKey('https://www.youtube.com/watch?v=abc123&si=xyz999&t=12'),
    'https://www.youtube.com/watch?v=abc123',
  );
  assert.equal(normalizeQueryKey('  Jay   Chou - 晴天 '), 'jay chou - 晴天');
});

test('enqueueDownloadWithStatus deduplicates active tasks for the same user', () => {
  _resetQueueForTests({ maxConcurrent: 0 });
  const first = enqueueDownloadWithStatus('Jay Chou - 晴天', 269, 'user-a');
  const second = enqueueDownloadWithStatus('  jay chou - 晴天 ', 269, 'user-a');
  const third = enqueueDownloadWithStatus('Jay Chou - 晴天', 269, 'user-b');

  assert.equal(first.alreadyQueued, false);
  assert.equal(second.alreadyQueued, true);
  assert.equal(second.task.id, first.task.id);
  assert.equal(third.alreadyQueued, false);
  assert.notEqual(third.task.id, first.task.id);
  assert.equal(listTasks('user-a').length, 1);
});

test('priority download and prioritizeTask move a queued task to position #1', () => {
  _resetQueueForTests({ maxConcurrent: 0 });
  const a = enqueueDownloadWithStatus('Song A', undefined, 'user-a').task;
  const b = enqueueDownloadWithStatus('Song B', undefined, 'user-a').task;
  const c = enqueueDownloadWithStatus('Song C', undefined, 'user-a', { priority: true }).task;

  assert.equal(listTasks('user-a').map((t) => t.id).join(','), `${c.id},${a.id},${b.id}`);

  const bumped = prioritizeTask(b.id, 'user-a');
  assert.ok(bumped);
  assert.equal(bumped.priority, true);
  assert.equal(bumped.queuePosition, 1);
  assert.equal(listTasks('user-a')[0].id, b.id);
});

test('retryTask resets a cancelled/failed task in place and repeated retries are idempotent', () => {
  _resetQueueForTests({ maxConcurrent: 0 });
  const { task } = enqueueDownloadWithStatus('Song Retry', undefined, 'user-a');
  assert.equal(cancelTask(task.id, 'user-a'), true);

  const r1 = retryTask(task.id, 'user-a');
  assert.ok(r1);
  assert.equal(r1.alreadyQueued, false);
  assert.equal(r1.task.id, task.id);
  assert.equal(r1.task.status, 'queued');

  // Clicking retry again immediately must NOT create a second task
  const r2 = retryTask(task.id, 'user-a');
  assert.ok(r2);
  assert.equal(r2.alreadyQueued, true);
  assert.equal(r2.task.id, task.id);
  assert.equal(listTasks('user-a').length, 1);
});

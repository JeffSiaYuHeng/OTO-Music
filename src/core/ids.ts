import crypto from 'node:crypto';

export function newTaskId(): string {
  return crypto.randomBytes(8).toString('hex');
}

export function sha1(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex');
}

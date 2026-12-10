import { describe, expect, it } from 'vitest';

import { failureReason } from './client.ts';

// What Node gives when no address of a host answers: a code, and no message.
const refused = () => Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' });

const failed = (cause: Error) => new Error('Failed query: select 1', { cause });

describe('failureReason', () => {
  it("gives the cause's message, or its code when it has no message", () => {
    expect(failureReason(failed(new Error('terminating connection')))).toBe(
      'terminating connection',
    );
    expect(failureReason(failed(refused()))).toBe('ECONNREFUSED');
  });

  it('gives the code of an error with neither a message nor a cause', () => {
    expect(failureReason(refused())).toBe('ECONNREFUSED');
  });

  it('gives nothing when the error already says why', () => {
    expect(failureReason(new Error('connect ETIMEDOUT'))).toBeUndefined();
    expect(failureReason('not an error')).toBeUndefined();
  });
});

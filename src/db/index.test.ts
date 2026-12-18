import assert from 'node:assert/strict';
import test from 'node:test';
import { isTransientDbDisconnectError } from './index.ts';

test('isTransientDbDisconnectError classifies Cloud SQL idle disconnects and socket resets', () => {
  assert.equal(
    isTransientDbDisconnectError(new Error('Connection terminated unexpectedly')),
    true,
  );
  assert.equal(
    isTransientDbDisconnectError(Object.assign(new Error('reset'), { code: 'ECONNRESET' })),
    true,
  );
  assert.equal(
    isTransientDbDisconnectError(Object.assign(new Error('admin shutdown'), { code: '57P01' })),
    true,
  );
  assert.equal(
    isTransientDbDisconnectError(Object.assign(new Error('syntax error at or near FROM'), { code: '42601' })),
    false,
  );
  assert.equal(isTransientDbDisconnectError(null), false);
});

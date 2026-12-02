import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  libraryWorkspace,
  listPatterns,
  savePattern,
  importPattern,
  deletePattern,
} from '../src/local/library';
import { guideIdentity } from '../src/local/sewingGuide';
import type { UniversalPatternBundle } from '../src/types/pattern';
const id = 'ac134893-b478-4b9d-832d-60a24dc03aba';
const member = {
  role: 'member' as const,
  email: 'test@example.invalid',
  complimentary: false,
  plans: [],
};
test('member workspace requires the server identity and preserves it in authorized offline sessions', () => {
  assert.equal(libraryWorkspace({ account: null }), undefined);
  assert.equal(libraryWorkspace({ account: { ...member, role: 'owner' } }), undefined);
  assert.equal(
    libraryWorkspace({ account: { ...member, role: 'owner' }, workspaceId: id, legacyWorkspace: true }),
    undefined,
  );
  assert.equal(libraryWorkspace({ account: null, workspaceId: id, legacyWorkspace: true }), undefined);
  assert.equal(libraryWorkspace({ account: member, workspaceId: id, legacyWorkspace: true }), id);
  assert.equal(libraryWorkspace({ account: member }), null);
  assert.equal(libraryWorkspace({ account: member, workspaceId: 'owner' }), null);
  assert.equal(libraryWorkspace({ account: member, workspaceId: id.toUpperCase() }), id);
  assert.equal(libraryWorkspace({ account: null, workspaceId: id }), id);
});
test('missing member identity refuses every project mutation and never opens the legacy library', async () => {
  const project = { id: 'existing' } as UniversalPatternBundle;
  for (const operation of [
    () => listPatterns(null),
    () => savePattern(project, null),
    () => importPattern(project, null),
    () => deletePattern(project.id, null),
  ]) {
    await assert.rejects(operation, /workspace is confirmed/);
  }
});
test('importing identical geometry on two accounts gives each its own sewing progress while retaining legacy keys', () => {
  const p = {
    id: 'pattern',
    baseSize: 'A',
    pieces: [],
    techPack: { assemblySteps: [] },
  } as unknown as UniversalPatternBundle;
  assert.match(guideIdentity(p), /^pattern-engine\.sewing-guide\.v1\.pattern\./);
  assert.notEqual(guideIdentity(p, id), guideIdentity(p));
  assert.notEqual(guideIdentity(p, id), guideIdentity(p, 'e150b976-f16e-45aa-9bcd-70542419aaba'));
});

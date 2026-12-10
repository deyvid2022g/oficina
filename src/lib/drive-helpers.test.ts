import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVE_FOLDER_MIME,
  buildDriveListQuery,
  escapeDriveQueryValue,
  formatDriveProjectPath,
  isValidDriveId,
} from './drive-helpers';

test('isValidDriveId accepts valid Google Drive IDs and rejects unsafe strings', () => {
  assert.equal(isValidDriveId('1AbCdEfGhIjKlMnOpQrStUvWxYz_0123-45'), true);
  assert.equal(isValidDriveId('abc'), false);
  assert.equal(isValidDriveId("1234' or 1=1"), false);
  assert.equal(isValidDriveId('../etc/passwd'), false);
  assert.equal(isValidDriveId(''), false);
});

test('escapeDriveQueryValue escapes single quotes and backslashes', () => {
  assert.equal(escapeDriveQueryValue("O'Connor\\Docs"), "O\\'Connor\\\\Docs");
});

test('buildDriveListQuery combines folder-only filter, parent folder, and search query', () => {
  const foldersOnly = buildDriveListQuery({ onlyFolders: true });
  assert.equal(
    foldersOnly,
    `trashed = false and mimeType = '${DRIVE_FOLDER_MIME}'`,
  );

  const inFolder = buildDriveListQuery({
    folderId: 'folder_123456',
    query: "Q1 'Report'",
  });
  assert.equal(
    inFolder,
    "trashed = false and 'folder_123456' in parents and name contains 'Q1 \\'Report\\''",
  );

  // Invalid folderId is safely ignored instead of injected
  const unsafe = buildDriveListQuery({ folderId: "bad'id" });
  assert.equal(unsafe, 'trashed = false');
});

test('formatDriveProjectPath formats linked Google Drive folder label cleanly', () => {
  assert.equal(
    formatDriveProjectPath({ id: 'folder_1234', name: 'Proyecto Web 2026' }),
    'Google Drive / Proyecto Web 2026',
  );
  assert.equal(formatDriveProjectPath(null), undefined);
});

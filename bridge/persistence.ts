import fs from 'node:fs';
import path from 'node:path';
import type { OfficeSnapshot } from '../shared/index';

export function getStateFilePath(workspaceRoot: string = process.cwd()): string {
  return path.join(workspaceRoot, '.legoagent-state.json');
}

export function loadPersistedSnapshot(
  workspaceRoot: string = process.cwd(),
): Partial<OfficeSnapshot> | null {
  const filePath = getStateFilePath(workspaceRoot);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<OfficeSnapshot>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function savePersistedSnapshot(
  snapshot: OfficeSnapshot,
  workspaceRoot: string = process.cwd(),
): void {
  const filePath = getStateFilePath(workspaceRoot);
  try {
    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), 'utf8');
  } catch {
    // Non-fatal if filesystem is temporarily locked
  }
}

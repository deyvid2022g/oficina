import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBridgeConfig } from '../bridge/config';
import { resolveWindowsExecutable } from '../bridge/process-utils';
import { selectOptimalModelTier } from '../bridge/cli-runner';

describe('Puente Local Windows (Configuración y Utilidades)', () => {
  it('vincula por defecto a 127.0.0.1 y puertos 55211/55212 sin rutas POSIX hardcodeadas', () => {
    const cfg = resolveBridgeConfig(process.cwd());
    expect(cfg.host).toBe('127.0.0.1');
    expect(cfg.wsPort).toBe(55211);
    expect(cfg.httpPort).toBe(55212);
    expect(path.isAbsolute(cfg.antigravityLogsDir)).toBe(true);
    expect(path.isAbsolute(cfg.cursorLogsDir)).toBe(true);
  });

  it('resuelve ejecutables existentes en PATH de Windows (ej. node)', () => {
    const resolved = resolveWindowsExecutable('node');
    expect(resolved).not.toBeNull();
    expect(resolved!.command.toLowerCase()).toContain('node');
  });

  it('devuelve null para binarios inexistentes sin lanzar excepción', () => {
    const resolved = resolveWindowsExecutable('binary_that_does_not_exist_xyz');
    expect(resolved).toBeNull();
  });

  it('enruta cada rol al tier de modelo más económico según complejidad', () => {
    expect(selectOptimalModelTier('ai_ceo')).toBe('pro');
    expect(selectOptimalModelTier('tech_lead')).toBe('pro');
    expect(selectOptimalModelTier('developer')).toBe('flash');
    expect(selectOptimalModelTier('copywriter')).toBe('flash_lite');
    expect(selectOptimalModelTier('doc_engineer')).toBe('flash_lite');
  });
});

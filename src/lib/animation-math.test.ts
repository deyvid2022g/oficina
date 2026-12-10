import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBubbleVerticalOffsets,
  computeLimbTargets,
  computeSeatOffsets,
  dampAngle,
  dampValue,
  getMinifigAppearance,
  wrapAngleDelta,
} from './animation-math';

test('wrapAngleDelta takes shortest arc across the +/-PI seam', () => {
  const delta = wrapAngleDelta(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(delta - 0.2) < 1e-6, `Expected ~0.2, got ${delta}`);

  const reverse = wrapAngleDelta(-Math.PI + 0.1, Math.PI - 0.1);
  assert.ok(Math.abs(reverse + 0.2) < 1e-6, `Expected ~-0.2, got ${reverse}`);
});

test('dampAngle moves smoothly across +/-PI without 360-degree flip', () => {
  const next = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 12, 0.05);
  assert.ok(next > Math.PI - 0.1, 'Should rotate forward past PI, not spin backward');
  assert.ok(next < Math.PI + 0.15, 'Should not overshoot target');
});

test('dampValue is frame-rate independent and monotonic', () => {
  const oneBigStep = dampValue(0, 10, 8, 0.1);
  const halfStep1 = dampValue(0, 10, 8, 0.05);
  const twoSmallSteps = dampValue(halfStep1, 10, 8, 0.05);
  assert.ok(Math.abs(oneBigStep - twoSmallSteps) < 1e-9);
});

test('computeSeatOffsets clamps blend and smoothly lowers hips onto cushion', () => {
  const standing = computeSeatOffsets(0);
  assert.equal(standing.rootOffsetY, 0);
  assert.equal(standing.legOffsetZ, 0);

  const seated = computeSeatOffsets(1);
  assert.equal(seated.rootOffsetY, -0.08);
  assert.equal(seated.legOffsetZ, 0.05);

  const clamped = computeSeatOffsets(1.5);
  assert.equal(clamped.rootOffsetY, -0.08);
});

test('computeLimbTargets produces seated legs when seated and opposing stride when walking', () => {
  const walking = computeLimbTargets('walk', false, Math.PI / 2, 1.0);
  assert.ok(walking.leftArmX > 0.5);
  assert.ok(walking.rightArmX < -0.5);
  assert.ok(walking.leftLegX < -0.4);
  assert.ok(walking.rightLegX > 0.4);
  assert.ok(walking.bobY > 0);

  const typing = computeLimbTargets('sit_type', true, 0, 1.0);
  assert.equal(typing.leftLegX, -Math.PI / 2);
  assert.equal(typing.rightLegX, -Math.PI / 2);
  assert.ok(typing.leftArmX < -0.9, 'Arms should reach forward toward keyboard');

  const celebrating = computeLimbTargets('celebrate', false, 0, 1.0);
  assert.ok(celebrating.leftArmX < -2.4, 'Arms should be raised overhead');
});

test('computeLimbTargets never bends legs into mid-air sitting pose when isSeated is false', () => {
  const standingReview = computeLimbTargets('sit_type', false, 0, 1.0);
  assert.equal(standingReview.leftLegX, 0);
  assert.equal(standingReview.rightLegX, 0);
});

test('computeBubbleVerticalOffsets staggers nearby speakers and keeps distant speakers at baseline', () => {
  const offsets = computeBubbleVerticalOffsets([
    { id: 'doc_engineer', x: 11.75, z: -0.28 },
    { id: 'release_manager', x: 9.05, z: -0.28 },
    { id: 'developer', x: -8.2, z: 5.4 },
  ]);
  assert.equal(offsets.doc_engineer, 0);
  assert.ok(offsets.release_manager! > 1.0, 'Nearby speaker bubble must elevate to avoid overlap');
  assert.equal(offsets.developer, 0, 'Distant speaker stays at baseline height');
});

test('getMinifigAppearance provides distinct styles for core roles and deterministic fallback for custom hires', () => {
  assert.equal(getMinifigAppearance('ai_ceo').headgear, 'ceo_crown');
  assert.equal(getMinifigAppearance('designer').headgear, 'beret');
  assert.equal(getMinifigAppearance('security_auditor').glasses, 'visor');

  const customA = getMinifigAppearance('hire_custom_1');
  const customB = getMinifigAppearance('hire_custom_1');
  assert.deepEqual(customA, customB);
});

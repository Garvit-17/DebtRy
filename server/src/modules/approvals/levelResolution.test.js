import { describe, it, expect } from 'vitest';
import { resolveApprove, resolveTerminal } from './levelResolution.js';

function step(id, level, designation, approvalType, status) {
  return { id, level, designation, approvalType, status };
}

describe('resolveApprove', () => {
  it('AND level stays incomplete until every row approves', () => {
    const steps = [
      step(1, 1, 'ACM', 'AND', 'pending'),
      step(2, 1, 'ZCM', 'AND', 'pending'),
    ];
    const { steps: next, levelComplete } = resolveApprove(steps, 1, 1);
    expect(levelComplete).toBe(false);
    expect(next.find((s) => s.id === 1).status).toBe('approved');
    expect(next.find((s) => s.id === 2).status).toBe('pending');
  });

  it('AND level completes once the last row approves', () => {
    const steps = [
      step(1, 1, 'ACM', 'AND', 'approved'),
      step(2, 1, 'ZCM', 'AND', 'pending'),
    ];
    const { steps: next, levelComplete } = resolveApprove(steps, 1, 2);
    expect(levelComplete).toBe(true);
    expect(next.find((s) => s.id === 2).status).toBe('approved');
  });

  it('OR level completes on the first approval and skips the sibling', () => {
    const steps = [
      step(1, 1, 'ACM', 'OR', 'pending'),
      step(2, 1, 'ZCM', 'OR', 'pending'),
    ];
    const { steps: next, levelComplete } = resolveApprove(steps, 1, 1);
    expect(levelComplete).toBe(true);
    expect(next.find((s) => s.id === 1).status).toBe('approved');
    expect(next.find((s) => s.id === 2).status).toBe('skipped');
  });

  it('does not touch rows at other levels', () => {
    const steps = [
      step(1, 1, 'ACM', 'OR', 'pending'),
      step(2, 2, 'ZCM', 'OR', 'waiting'),
    ];
    const { steps: next } = resolveApprove(steps, 1, 1);
    expect(next.find((s) => s.id === 2).status).toBe('waiting');
  });

  it('does not mutate the input array', () => {
    const steps = [step(1, 1, 'ACM', 'OR', 'pending')];
    resolveApprove(steps, 1, 1);
    expect(steps[0].status).toBe('pending');
  });
});

describe('resolveTerminal', () => {
  it('marks the caller step and skips every other open row across all levels', () => {
    const steps = [
      step(1, 1, 'ACM', 'AND', 'pending'),
      step(2, 1, 'ZCM', 'AND', 'pending'),
      step(3, 2, 'NCM', 'OR', 'waiting'),
    ];
    const next = resolveTerminal(steps, 1, 'rejected');
    expect(next.find((s) => s.id === 1).status).toBe('rejected');
    expect(next.find((s) => s.id === 2).status).toBe('skipped');
    expect(next.find((s) => s.id === 3).status).toBe('skipped');
  });

  it('supports sent_back as the decision', () => {
    const steps = [step(1, 1, 'ACM', 'AND', 'pending')];
    const next = resolveTerminal(steps, 1, 'sent_back');
    expect(next.find((s) => s.id === 1).status).toBe('sent_back');
  });

  it('leaves already-decided rows alone', () => {
    const steps = [
      step(1, 1, 'ACM', 'AND', 'approved'),
      step(2, 1, 'ZCM', 'AND', 'pending'),
    ];
    const next = resolveTerminal(steps, 2, 'rejected');
    expect(next.find((s) => s.id === 1).status).toBe('approved');
  });
});

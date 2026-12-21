import { describe, expect, it } from 'vitest';
import { App, getShellSummary } from './App';

describe('Web Phase 0 shell', () => {
  it('provides honest disclosure and emergency helpline text', () => {
    const summary = getShellSummary();
    expect(summary.title).toBe('CivicConnect');
    expect(summary.disclosure).toContain('independent civic-tech platform');
    expect(summary.emergency).toContain('112');
  });

  it('renders a React element without crashing', () => {
    const element = App();
    expect(element).toBeTruthy();
  });
});

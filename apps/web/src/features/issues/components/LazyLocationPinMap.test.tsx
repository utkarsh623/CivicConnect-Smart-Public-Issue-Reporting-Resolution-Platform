// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import '../../../lib/i18n';
import { LazyLocationPinMap } from './LazyLocationPinMap';

vi.mock('./LocationPinMap', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

it('keeps location inputs usable when the map bundle is missing after deployment', async () => {
  const { unmount } = render(
    <form>
      <Suspense fallback={null}>
        <LazyLocationPinMap pin={null} onChange={vi.fn()} />
      </Suspense>
      <input aria-label="Longitude" />
    </form>,
  );
  const field = screen.getByLabelText<HTMLInputElement>('Longitude');
  fireEvent.change(field, { target: { value: '76.8' } });
  expect((await screen.findByRole('status')).textContent).toContain('Use GPS');
  expect(screen.getByLabelText('Longitude')).toBe(field);
  expect(field.value).toBe('76.8');
  expect(screen.getByRole('button').getAttribute('type')).toBe('button');
  unmount();
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../lib/i18n';
import {
  getTurnstileSiteKey,
  TurnstileWidget,
  type TurnstileGlobal,
  type TurnstileRenderOptions,
} from './TurnstileWidget';

afterEach(() => {
  cleanup();
  document.getElementById('cf-turnstile-script')?.remove();
  delete window.turnstile;
});

describe('TurnstileWidget', () => {
  it('offers a fresh script if load completes without the widget API', async () => {
    const change = vi.fn();
    render(<TurnstileWidget siteKey="example" onTokenChange={change} />);
    const first = document.getElementById('cf-turnstile-script')!;
    fireEvent.load(first);
    const retry = await screen.findByRole('button');
    expect(change).toHaveBeenLastCalledWith(null);
    fireEvent.click(retry);
    const second = document.getElementById('cf-turnstile-script')!;
    expect(second).not.toBe(first);
    window.turnstile = { render: vi.fn(() => 'widget'), remove: vi.fn(), reset: vi.fn() };
    fireEvent.load(second);
    await waitFor(() => expect(window.turnstile?.render).toHaveBeenCalledOnce());
  });
  it('retries a failed script without submitting the form', async () => {
    const submit = vi.fn();
    render(
      <form onSubmit={submit}>
        <TurnstileWidget siteKey="example" onTokenChange={vi.fn()} />
      </form>,
    );
    const script = document.getElementById('cf-turnstile-script')!;
    fireEvent.error(script);
    const retry = await screen.findByRole('button');
    expect(script.isConnected).toBe(false);
    window.turnstile = { render: vi.fn(() => 'retry'), remove: vi.fn(), reset: vi.fn() };
    fireEvent.click(retry);
    await waitFor(() => expect(window.turnstile?.render).toHaveBeenCalledOnce());
    expect(submit).not.toHaveBeenCalled();
  });
  it('stays hidden when site key is empty or omitted', () => {
    expect(getTurnstileSiteKey('')).toBeUndefined();
    expect(getTurnstileSiteKey('   ')).toBeUndefined();
    expect(getTurnstileSiteKey('0x4AAAA-test')).toBe('0x4AAAA-test');

    const { container } = render(<TurnstileWidget siteKey={undefined} onTokenChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders explicitly, propagates token lifecycle, resets, and cleans up on unmount', async () => {
    let capturedOptions: TurnstileRenderOptions | null = null;
    const turnstileMock: TurnstileGlobal = {
      render: vi.fn((_el: HTMLElement, opts: TurnstileRenderOptions) => {
        capturedOptions = opts;
        return 'widget-1';
      }),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    window.turnstile = turnstileMock;

    const onTokenChange = vi.fn();
    const { rerender, unmount } = render(
      <TurnstileWidget siteKey="0x4AAAA-site" resetKey={0} onTokenChange={onTokenChange} />,
    );

    await waitFor(() => {
      expect(turnstileMock.render).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('turnstile-container')).toBeInTheDocument();

    act(() => {
      capturedOptions?.callback('cf-tok-123');
    });
    expect(onTokenChange).toHaveBeenCalledWith('cf-tok-123');

    act(() => {
      capturedOptions?.['expired-callback']?.();
    });
    expect(onTokenChange).toHaveBeenLastCalledWith(null);

    act(() => {
      capturedOptions?.['error-callback']?.();
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    rerender(<TurnstileWidget siteKey="0x4AAAA-site" resetKey={1} onTokenChange={onTokenChange} />);
    await waitFor(() => {
      expect(turnstileMock.reset).toHaveBeenCalledWith('widget-1');
    });

    unmount();
    expect(turnstileMock.remove).toHaveBeenCalledWith('widget-1');
  });
});

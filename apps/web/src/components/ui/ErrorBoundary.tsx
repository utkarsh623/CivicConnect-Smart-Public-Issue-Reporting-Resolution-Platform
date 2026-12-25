import { Component, type ErrorInfo, type ReactNode } from 'react';
import { withTranslation, type WithTranslation } from 'react-i18next';

interface Props extends WithTranslation {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  reloadPage: boolean;
}

class ErrorBoundaryInner extends Component<Props, State> {
  public override state: State = { hasError: false, reloadPage: false };

  public static getDerivedStateFromError(error: unknown): State {
    // React.lazy retains a failed import. Remounting the same bundle cannot retry it.
    const reloadPage =
      error instanceof Error &&
      /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css|chunkloaderror/i.test(
        error.message,
      );
    return { hasError: true, reloadPage };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Phase 10 will report caught UI errors to Sentry without PII
  }

  private handleReset = (): void => {
    if (this.state.reloadPage) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, reloadPage: false });
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      const { t } = this.props;
      return (
        <div
          role="alert"
          className="mx-auto my-12 max-w-lg rounded-xl border border-red-300 bg-red-50 p-6 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100"
        >
          <h2 className="text-lg font-semibold">{t('errors.boundaryTitle')}</h2>
          <p className="mt-2 text-sm">{t('errors.boundaryBody')}</p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800"
          >
            {t('errors.reload')}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export const ErrorBoundary = withTranslation()(ErrorBoundaryInner);

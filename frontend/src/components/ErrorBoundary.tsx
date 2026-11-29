import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '../lib/logger.ts';
import { FullPageMessage } from './FullPageMessage.tsx';

type State = { hasError: boolean };

/** Last-resort boundary: logs render errors and shows a recoverable message. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error('Unhandled render error', { error, componentStack: info.componentStack });
  }

  render() {
    if (this.state.hasError) {
      return (
        <FullPageMessage
          title="Something went wrong"
          message="An unexpected error occurred."
          action={{ label: 'Reload', onClick: () => window.location.reload() }}
        />
      );
    }
    return this.props.children;
  }
}

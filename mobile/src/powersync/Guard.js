import React from 'react';
import { recordDiagnostic } from '../lib/diagnostics';
import { Loading } from './Loading';

// An error no code expected stays where it happened. A page that cannot be drawn says so, and the rest of the app goes on.

/** Around a page, or the whole app. It draws what is in it afresh when someone tries again. */
export class Guard extends React.Component {
  state = { failed: false, attempt: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    recordDiagnostic('page_failed', 'error', { page: this.props.name, message: error?.message, stack: info?.componentStack?.slice(0, 600) });
  }

  render() {
    if (!this.state.failed) return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
    const tryAgain = () => this.setState(({ attempt }) => ({ failed: false, attempt: attempt + 1 }));
    return <Loading message="Something went wrong on this page. What you had saved is still here." stopped actions={[{ label: 'Try again', onPress: tryAgain }]} />;
  }
}

/** For a navigator's `screenLayout`: each of its pages by itself. */
export const guardedScreen = ({ route, children }) => <Guard name={route.name}>{children}</Guard>;

/**
 * An error in a tap or a timer is written down, and the app goes on, as a page on the web does. React Native would close
 * the app over it, and version 0.81 damages its own memory on the way, so that the report is of something else
 * (facebook/react-native#56265, put right in 0.86). Gives what puts back how it was.
 */
export function outliveErrors() {
  const { ErrorUtils } = globalThis;
  if (!ErrorUtils || __DEV__) return () => undefined;
  const before = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error) => {
    recordDiagnostic('error_outlived', 'error', { message: error?.message, stack: String(error?.stack ?? '').slice(0, 600) });
    before(error, false);
  });
  return () => ErrorUtils.setGlobalHandler(before);
}

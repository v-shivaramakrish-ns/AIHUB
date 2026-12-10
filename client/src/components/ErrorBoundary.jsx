import { Component } from 'react';
import { api } from '../lib.js';

/**
 * Catches an error thrown while drawing a screen. Without this, one broken screen leaves a blank page with no message.
 * The message is shown, sent to the error log, and the person can try again, go to the dashboard or reload.
 * Changing `resetKey` (for example the page) clears the error by itself.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error, info) {
    const message = String((error && error.message) || error || 'Unknown error');
    const stack = String((info && info.componentStack) || '').split('\n').slice(0, 5).join('\n');
    api.post('/api/errors', { level: 'error', message: `Screen crashed: ${message}`.slice(0, 500), detail: stack, route: window.location.hash || '/' }).catch(() => {});
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const message = String(error.message || error);
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <h2>This screen could not be shown</h2>
          <p>Something on this page stopped working. This is a display problem: it does not change anything in your orgs. The error has been sent to the error log.</p>
          <pre className="crash-msg">{message.slice(0, 400)}</pre>
          <div className="crash-actions">
            <button type="button" className="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>
            <button type="button" className="btn" onClick={() => { window.location.hash = '#/'; this.setState({ error: null }); }}>Go to dashboard</button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>Reload Stratos</button>
          </div>
        </div>
      </div>
    );
  }
}

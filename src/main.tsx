import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <main className="empty-state">
          <h1 className="text-title">Something Went Wrong</h1>
          <p className="text-body">Your saved shots are safe. Reload to try again.</p>
          <button
            className="button button-primary control-lg"
            onClick={() => window.location.reload()}
          >
            Reload SwingSight
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
}

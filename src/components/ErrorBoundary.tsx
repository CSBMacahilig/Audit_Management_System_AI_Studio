import React from 'react';
import { clearSession } from '../utils/authStore';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  detail?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const message = error.message || 'An unexpected error occurred.';
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleSignOut = () => {
    clearSession();
    sessionStorage.clear();
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white/80 dark:bg-[#1B1330]/80 backdrop-blur-2xl rounded-2xl shadow-xl border border-red-200 dark:border-rose-400/25 p-8">
          <div className="flex items-center gap-3 mb-3">
            <span className="w-9 h-9 rounded-full bg-red-100 dark:bg-rose-500/20 text-red-700 dark:text-rose-200 flex items-center justify-center font-bold text-base">
              !
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-purple-50">Something went wrong</h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/75">
                CitySavings Audit Management System encountered a runtime or database error.
              </p>
            </div>
          </div>

          <div className="mt-4 p-4 rounded-xl bg-red-50/90 dark:bg-rose-950/50 border border-red-200 dark:border-rose-400/25 text-xs text-red-900 dark:text-rose-200 break-words">
            <div className="font-semibold">{this.state.message}</div>
            {this.state.detail && (
              <div className="mt-1 text-red-700 dark:text-rose-300 font-mono">{this.state.detail}</div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 bg-[#492785] hover:bg-[#3b1f6b] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Reload application
            </button>
            <button
              type="button"
              onClick={this.handleSignOut}
              className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
            >
              Sign out &amp; reset session
            </button>
          </div>
        </div>
      </div>
    );
  }
}

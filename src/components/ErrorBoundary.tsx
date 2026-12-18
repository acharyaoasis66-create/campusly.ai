import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Campusly ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] pt-safe pb-safe flex items-center justify-center bg-[#FAF9F6] dark:bg-[#0B0E14] px-5 py-12">
          <div className="max-w-md w-full bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Something interrupted Campusly
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2.5 text-sm font-medium rounded-xl bg-blue-700 text-white hover:bg-blue-800 transition-colors cursor-pointer"
            >
              Reload Campusly
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

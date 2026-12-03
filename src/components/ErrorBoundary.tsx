import React from 'react';
import { RotateCcw } from 'lucide-react';
import { IconButton } from './StudioControls';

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
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-paper border border-line rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">Studio Recovery</h2>
            <p className="text-sm text-muted leading-relaxed break-words">
              {this.state.message}
            </p>
            <div className="studio-setting-row"><span>Reload Studio</span>
              <IconButton label="Reload Studio" tone="primary" onClick={() => window.location.reload()}><RotateCcw aria-hidden /></IconButton>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

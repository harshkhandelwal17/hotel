import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { isChunkLoadError, triggerChunkReloadOnce } from '../../utils/lazyWithRetry';

/**
 * Prevents blank white screens after fresh deploys or transient component errors.
 * Automatically triggers a one-time reload on stale chunk errors and otherwise
 * renders a clean, branded recovery card.
 */
class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, isDeployMismatch: false };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      error,
      isDeployMismatch: isChunkLoadError(error)
    };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error)) {
      triggerChunkReloadOnce();
    }
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, isDeployMismatch: false });
    }
  }

  handleHardReload = () => {
    try {
      sessionStorage.removeItem('nx_chunk_reload_at');
    } catch (_) {}
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { isDeployMismatch } = this.state;

    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            {isDeployMismatch ? <RefreshCw size={22} /> : <AlertTriangle size={22} />}
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-black text-gray-900">
              {isDeployMismatch ? 'New Software Update Available' : 'Page Load Interrupted'}
            </h2>
            <p className="text-xs font-medium text-gray-500 leading-relaxed">
              {isDeployMismatch
                ? 'NXHotel ka naya update deploy hua hai. Latest screen load karne ke liye neeche Refresh button dabayein.'
                : 'Screen load karte waqt ek temporary issue aaya. Page refresh karke dobara try karein.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleHardReload}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-black hover:bg-gray-800 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all active:scale-95 cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Refresh Page</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default RouteErrorBoundary;

import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Admin frontend boundary caught error", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="su-app-shell flex min-h-screen items-center justify-center p-4">
          <div className="su-card max-w-xl rounded-xl p-6 text-left">
            <h1 className="mb-2 text-xl font-semibold text-white">Unexpected UI error</h1>
            <p className="mb-4 text-sm text-slate-300">{this.state.message || "Please refresh this page."}</p>
            <button
              className="rounded-md bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-500"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

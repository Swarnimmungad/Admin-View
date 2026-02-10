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
        <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 14 }}>
          <div className="glass" style={{ maxWidth: 620, padding: 20 }}>
            <h1 style={{ marginTop: 0 }}>Unexpected UI error</h1>
            <p style={{ color: "var(--muted)" }}>{this.state.message || "Please refresh this page."}</p>
            <button className="btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

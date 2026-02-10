import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="su-app-shell flex min-h-screen items-center justify-center p-4">
      <div className="su-card rounded-xl p-6 text-center">
        <h1 className="mb-2 text-2xl font-semibold text-white">404</h1>
        <p className="mb-4 text-sm text-slate-400">Page not found.</p>
        <Link to="/" className="rounded-md bg-blue-600 px-3 py-2 text-sm text-white">Home</Link>
      </div>
    </div>
  );
}

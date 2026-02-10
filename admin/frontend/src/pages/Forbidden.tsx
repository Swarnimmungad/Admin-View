import { Link } from "react-router-dom";

export default function Forbidden() {
  return (
    <div className="su-app-shell flex min-h-screen items-center justify-center p-4">
      <div className="su-card rounded-xl p-6 text-center">
        <h1 className="mb-2 text-xl font-semibold text-white">Forbidden</h1>
        <p className="mb-4 text-sm text-slate-400">You do not have permission to view this page.</p>
        <Link to="/app/dashboard" className="rounded-md bg-blue-600 px-3 py-2 text-sm text-white">Back to dashboard</Link>
      </div>
    </div>
  );
}

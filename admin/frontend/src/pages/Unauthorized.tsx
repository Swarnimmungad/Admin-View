import { Link } from "react-router-dom";

export default function Unauthorized() {
  return (
    <div className="su-app-shell flex min-h-screen items-center justify-center p-4">
      <div className="su-card rounded-xl p-6 text-center">
        <h1 className="mb-2 text-xl font-semibold text-white">Unauthorized</h1>
        <p className="mb-4 text-sm text-slate-400">Authentication is required.</p>
        <Link to="/login" className="rounded-md bg-blue-600 px-3 py-2 text-sm text-white">Go to login</Link>
      </div>
    </div>
  );
}

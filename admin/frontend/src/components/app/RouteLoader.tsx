export const RouteLoader = ({ label = "Loading" }: { label?: string }) => {
  return (
    <div className="su-app-shell flex min-h-screen items-center justify-center">
      <div className="su-card rounded-xl p-6 text-center">
        <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-300/20 border-t-blue-400" />
        <div className="text-sm text-slate-200">{label}...</div>
      </div>
    </div>
  );
};

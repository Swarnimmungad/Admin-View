export const RouteLoader = ({ label = "Loading" }: { label?: string }) => (
  <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
    <div className="glass" style={{ padding: 18 }}>{label}...</div>
  </div>
);

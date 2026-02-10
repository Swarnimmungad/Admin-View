export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="glass" style={{ borderColor: "rgba(239,68,68,0.4)", color: "#fecaca", background: "rgba(239,68,68,0.12)", padding: 12 }}>
      {message}
    </div>
  );
}

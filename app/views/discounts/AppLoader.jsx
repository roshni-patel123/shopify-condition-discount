export function AppLoader({ message = "Loading Condition Discount…" }) {
  return (
    <div
      style={{
        minHeight: "70vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        fontFamily:
          "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        background: "linear-gradient(180deg, #f6fbfa 0%, #ffffff 100%)",
      }}
    >
      <div style={{ textAlign: "center", maxWidth: 360 }}>
        <div
          style={{
            width: 44,
            height: 44,
            margin: "0 auto 16px",
            borderRadius: "50%",
            border: "3px solid #d7ebe7",
            borderTopColor: "#0f766e",
            animation: "dd-spin 0.8s linear infinite",
          }}
        />
        <div
          style={{
            fontSize: "1.05rem",
            fontWeight: 700,
            color: "#0f172a",
            marginBottom: 6,
          }}
        >
          {message}
        </div>
        <div style={{ fontSize: "0.9rem", color: "#64748b", lineHeight: 1.45 }}>
          Preparing your discounts and settings…
        </div>
        <style>{`
          @keyframes dd-spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    </div>
  );
}

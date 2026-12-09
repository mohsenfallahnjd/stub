export function StubMark({ size }: { size: number }) {
  const ticket = Math.round(size * 0.78);
  const height = Math.round(ticket * 0.62);
  return (
    <div
      style={{
        width: size,
        height: size,
        background: "#141414",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width={ticket} height={height} viewBox="0 0 32 20">
        <path
          fill="#f4efe6"
          d="M4 1.5h24a2 2 0 0 1 2 2V6a4.2 4.2 0 0 0 0 8v2.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V14a4.2 4.2 0 0 0 0-8V3.5a2 2 0 0 1 2-2z"
        />
        <path fill="#141414" d="M22 4.2h1.35v2.15H22zm0 3.7h1.35v2.15H22zm0 3.7h1.35V13.9H22z" />
      </svg>
    </div>
  );
}

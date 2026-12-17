"use client";

export default function Error({ error }: { error: Error }) {
  return (
    <pre style={{ padding: 24, color: "var(--bad)", whiteSpace: "pre-wrap" }}>
      Could not load the plan: {error.message}
    </pre>
  );
}

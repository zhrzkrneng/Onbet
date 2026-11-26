"use client";

export function RetryButton() {
  return (
    <button className="btn btn-p" onClick={() => (window.location.href = "/")}>
      تلاش دوباره
    </button>
  );
}

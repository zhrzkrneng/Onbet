import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid3" style={{ gridTemplateColumns: "1fr" }}>
      <div className="card notice">
        <b>صفحه پیدا نشد</b>
        بازی یا صفحه‌ای که دنبالش هستید وجود ندارد یا حذف شده است.
        <div style={{ marginTop: 16 }}>
          <Link className="btn btn-p" href="/">بازگشت به خانه</Link>
        </div>
      </div>
    </div>
  );
}

"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/client";
import { fmtMoney } from "@/lib/i18n";
import { RequireLogin } from "@/components/RequireLogin";

/** Development-only payment gateway. Real gateways redirect to the bank instead. */
function Sandbox({ id }: { id: string }) {
  const router = useRouter();
  const [p, setP] = useState<{ amount: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ amount: number; status: string }>(`/v1/payments/${id}`).then(setP).catch((e) => setError(errorMessage(e)));
  }, [id]);

  const finish = async (result: "success" | "cancel") => {
    setBusy(true);
    try {
      await apiFetch(`/v1/payments/${id}/sandbox`, { method: "POST", body: { result } });
      router.replace(`/wallet?payment=${id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 460 }}>
      <div className="card panel" style={{ textAlign: "center" }}>
        <div className="soon">🧪 درگاه آزمایشی — هیچ پول واقعی جابه‌جا نمی‌شود.</div>
        <h1 style={{ marginBottom: 6 }}>پرداخت</h1>
        {error && <div className="err">{error}</div>}
        {p && (
          <>
            <p style={{ color: "var(--muted)" }}>مبلغ قابل پرداخت</p>
            <div className="num" style={{ fontSize: 30, fontWeight: 700, margin: "6px 0 18px" }}>{fmtMoney(p.amount)} <small style={{ fontSize: 14 }}>تومان</small></div>
            {p.status === "pending" ? (
              <div style={{ display: "grid", gap: 8 }}>
                <button className="btn btn-p btn-block" disabled={busy} onClick={() => finish("success")}>پرداخت موفق</button>
                <button className="btn btn-o btn-block" disabled={busy} onClick={() => finish("cancel")}>انصراف</button>
              </div>
            ) : (
              <button className="btn btn-o btn-block" onClick={() => router.replace("/wallet")}>این پرداخت قبلاً انجام شده — بازگشت</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function SandboxPayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <RequireLogin title="پرداخت">
      <Sandbox id={id} />
    </RequireLogin>
  );
}

"use client";

// 💰 جدول شرايح العمولة والشريحة الحالية متعلّم عليها (الداشبورد وتطبيق المناديب) - the commission tiers, the current one highlighted
import { commissionStartText, rateText, type Commission } from "@/lib/commission";

const n = (v: number) => Math.round(v).toLocaleString("en-US");

export default function CommissionTable({ c, big = false }: { c: Commission; big?: boolean }) {
  const text = big ? "text-[16px]" : "text-[15px]";
  return (
    <div className="flex flex-col gap-2">
      {!c.started && <p className="rounded-lg bg-statusAmber/10 px-3 py-1.5 text-center text-[14px] font-bold text-statusAmber">العمولة تبدأ من {commissionStartText()}</p>}
      <table className={`w-full border-separate border-spacing-y-1 ${text}`}>
        <thead>
          <tr className="text-[13px] text-gray-400">
            <th className="px-3 text-start font-bold">باكت الشهر</th>
            <th className="px-3 text-end font-bold">ج.م للباكت</th>
          </tr>
        </thead>
        <tbody>
          {c.tiers.map((t, i) => {
            const on = i === c.tier;
            return (
              <tr key={t.from} className={on ? "bg-brandOrange/15 text-white" : "text-gray-300"} aria-current={on ? "true" : undefined}>
                <td className={`rounded-s-lg px-3 py-1.5 ${on ? "font-extrabold" : ""}`}>
                  <span className="font-numbers">{n(t.from)}</span>
                  {t.to === null ? (
                    <span className="text-gray-400"> وأكتر</span>
                  ) : (
                    <>
                      <span className="text-gray-400"> لحد </span>
                      <span className="font-numbers">{n(t.to)}</span>
                    </>
                  )}
                </td>
                <td className={`rounded-e-lg px-3 py-1.5 text-end font-numbers ${on ? "font-extrabold text-brandOrange" : ""}`}>
                  {rateText(t.rate)}
                  {on && <span className="ms-2 text-[12px] font-bold text-brandOrange">◀ انت هنا</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-center text-[13px] text-gray-400">
        سعر الشريحة اللي توصلها بيتحسب على <b className="text-gray-200">كل</b> باكت الشهر · المرتجع بيتخصم · بتبدأ من الأول كل شهر
      </p>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { ComparisonSection } from "@/components/comparison-section";
import { DeleteTransactionButton } from "@/components/delete-transaction-button";
import { EditTransactionModal } from "@/components/edit-transaction-modal";
import { QuickTransactionButtons } from "@/components/quick-transaction-buttons";
import { SettlementButton, type SettlementSuggestion } from "@/components/settlement-button";
import type { MemberOption } from "@/components/payer-picker";
import { calculateFinance, getSettlementSuggestion, type FinanceTransaction } from "@/lib/finance";
import { eyebrowClass, panelClass } from "@/lib/ui";

export type ClientTransaction = FinanceTransaction & { description: string; date: string; createdByName: string; createdByMemberId: string | null; paidByName: string | null; soldByName: string | null; leadId: string | null; sellerCredits: Array<{ memberId: string; name: string }> };
export type ClientSettlement = { id: string; amountCents: number; date: string; note: string | null; createdByName: string; fromMember: { name: string }; toMember: { name: string }; fromMemberId: string; toMemberId: string };

const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const dateFormatter = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });
function parseAmount(value: string) { const amount = Number(value.includes(",") ? value.replace(/\./g, "").replace(",", ".") : value); return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : null; }
function emptyTotals() { return { soldSoloCents: 0, soldJointCents: 0, entitledIncomeCents: 0, sharedExpenseCents: 0, actualIncomeCents: 0, actualExpenseCents: 0, sentSettlementCents: 0, receivedSettlementCents: 0, actualNetCents: 0, settlementCents: 0 }; }

function TransactionList({ transactions, members }: { transactions: ClientTransaction[]; members: MemberOption[] }) {
  return <section><div className="mb-5 flex items-end justify-between gap-4"><div><p className={eyebrowClass}>Son hareketler</p><h2 className="mt-1 text-xl font-black tracking-tight text-slate-950">Kayıtlar</h2></div><span className="text-xs font-medium text-slate-400">En yeni 100</span></div>{transactions.length === 0 ? <div className="rounded-3xl bg-white px-5 py-12 text-center text-sm text-slate-500">Henüz kayıt yok.</div> : <ul className="divide-y divide-slate-100 rounded-3xl border border-slate-200/80 bg-white px-5 py-5 shadow-[0_12px_38px_rgb(25_55_36_/_0.05)] sm:px-6 sm:py-6">{transactions.map((transaction) => { const income = transaction.type === "INCOME"; const optimistic = transaction.id.startsWith("optimistic-"); const profit = !income ? null : transaction.saleMode === "SOLO" ? `${transaction.soldByName ?? "Seçilmedi"} 2:1` : transaction.saleMode === "JOINT" ? "Birlikte 1:1" : "Kâr paylaşımı seçilmedi"; return <li key={transaction.id} className="flex items-center gap-3 py-4 first:pt-0 last:pb-0 max-sm:grid max-sm:grid-cols-[2.25rem_minmax(0,1fr)] max-sm:items-start"><div className={income ? "grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-green-100 text-lg font-black text-green-700" : "grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-100 text-lg font-black text-rose-600"}>{income ? "↑" : "↓"}</div><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold text-slate-800">{transaction.description}</p><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400"><time>{dateFormatter.format(new Date(transaction.date))}</time><span>·</span><span>Ekleyen: {transaction.createdByName}</span>{profit ? <><span>·</span><span>{profit}</span></> : null}{income && transaction.sellerCredits.length ? <><span>·</span><span>Satıcı: {transaction.sellerCredits.map((entry) => entry.name).join(" + ")}</span></> : null}<span>·</span><span>{transaction.paidByName ? `${transaction.paidByName} ${income ? "aldı" : "ödedi"}` : "Bölüşüldü"}</span>{optimistic ? <><span>·</span><span className="font-bold text-amber-600">Kaydediliyor…</span></> : null}</div></div><div className="flex shrink-0 items-center gap-3 max-sm:col-start-2 max-sm:mt-2 max-sm:w-full max-sm:justify-between"><p className={income ? "text-sm font-black text-emerald-700" : "text-sm font-black text-rose-600"}>{income ? "+" : "−"}{currency.format(transaction.amountCents / 100)}</p>{optimistic ? null : <><EditTransactionModal transaction={{ id: transaction.id, type: transaction.type, amountCents: transaction.amountCents, description: transaction.description, date: transaction.date.slice(0, 10), paidByMemberId: transaction.paidByMemberId, saleMode: transaction.saleMode, soldByMemberId: transaction.soldByMemberId, leadId: transaction.leadId, creditedSellerIds: transaction.sellerCredits.map((entry) => entry.memberId) }} members={members} /><DeleteTransactionButton id={transaction.id} description={transaction.description} /></>}</div></li>; })}</ul>}</section>;
}

export function TransactionsPanel({ initialTransactions, members, currentMemberId, currentMemberName, defaultDate }: { initialTransactions: ClientTransaction[]; members: MemberOption[]; currentMemberId: string; currentMemberName: string; defaultDate: string }) {
  const [pendingTransactions, setPendingTransactions] = useState<ClientTransaction[]>([]);
  const visible = pendingTransactions.filter((pending) => !initialTransactions.some((item) => item.amountCents === pending.amountCents && item.description === pending.description && item.date.slice(0, 10) === pending.date.slice(0, 10)));
  function beforeSubmit(formData: FormData) {
    const amount = typeof formData.get("amount") === "string" ? parseAmount(String(formData.get("amount"))) : null; const type = formData.get("type"); if (!amount || (type !== "INCOME" && type !== "EXPENSE")) return;
    const attribution = String(formData.get("salesAttribution") ?? "");
    const creditedIds = attribution === "JOINT" ? members.map((member) => member.id) : attribution ? [attribution] : [];
    const item: ClientTransaction = { id: `optimistic-${crypto.randomUUID()}`, type, amountCents: amount, description: String(formData.get("description") || "Açıklama yok"), date: `${String(formData.get("date") || defaultDate)}T12:00:00.000Z`, createdByName: currentMemberName, createdByMemberId: currentMemberId, paidByMemberId: formData.get("paidByMemberId") === "SPLIT" ? null : String(formData.get("paidByMemberId")), paidByName: members.find((member) => member.id === formData.get("paidByMemberId"))?.name ?? null, saleMode: formData.get("saleMode") === "SOLO" ? "SOLO" : formData.get("saleMode") === "JOINT" ? "JOINT" : "UNASSIGNED", soldByMemberId: String(formData.get("soldByMemberId") || "") || null, soldByName: members.find((member) => member.id === formData.get("soldByMemberId"))?.name ?? null, leadId: null, sellerCredits: creditedIds.map((id) => ({ memberId: id, name: members.find((member) => member.id === id)?.name ?? "" })) };
    setPendingTransactions((current) => [item, ...current]); return item.id;
  }
  return <><div className="mb-4 mt-6 flex justify-end"><QuickTransactionButtons members={members} currentMemberId={currentMemberId} defaultDate={defaultDate} onBeforeSubmit={beforeSubmit} onActionError={(id) => id && setPendingTransactions((current) => current.filter((item) => item.id !== id))} /></div><TransactionList transactions={[...visible, ...initialTransactions]} members={members} /></>;
}

export function FinanceAnalyticsPanel({ transactions, members, settlements }: { transactions: ClientTransaction[]; members: MemberOption[]; settlements: ClientSettlement[] }) {
  const [range, setRange] = useState("all");
  const filtered = useMemo(() => { if (range === "all") return transactions; const days = Number(range); const cutoff = new Date(); cutoff.setHours(0, 0, 0, 0); cutoff.setDate(cutoff.getDate() - (days - 1)); return transactions.filter((item) => new Date(item.date) >= cutoff); }, [range, transactions]);
  const finance = calculateFinance(members, filtered, range === "all" ? settlements : []);
  const allFinance = calculateFinance(members, transactions, settlements);
  const suggestion = getSettlementSuggestion(members, transactions, settlements);
  const suggestionForButton: SettlementSuggestion | null = suggestion ? { ...suggestion, fromName: members.find((member) => member.id === suggestion.fromMemberId)?.name ?? "", toName: members.find((member) => member.id === suggestion.toMemberId)?.name ?? "" } : null;
  const rows = members.map((member) => ({ name: member.name, ...(finance.totals.get(member.id) ?? emptyTotals()) }));
  const unassignedSales = filtered.filter((item) => item.type === "INCOME" && item.sellerCredits.length === 0);
  const incomeSales = filtered.filter((item) => item.type === "INCOME");
  const sellerIds = (item: ClientTransaction) => [...new Set(item.sellerCredits.map((entry) => entry.memberId))];
  const attributionColumns = [
    ...members.slice(0, 2).map((member) => ({
      id: member.id,
      name: member.name,
      sales: incomeSales.filter((item) => { const ids = sellerIds(item); return ids.length === 1 && ids[0] === member.id; }),
    })),
    { id: "joint", name: "Birlikte", sales: incomeSales.filter((item) => sellerIds(item).length > 1) },
  ];
  return <><div className="mt-6 flex justify-end"><select value={range} onChange={(event) => setRange(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-600"><option value="all">Tüm zamanlar</option><option value="30">Son 30 gün</option><option value="7">Son 7 gün</option><option value="1">Bugün</option></select></div>
    <section className="mt-4 grid gap-4 sm:grid-cols-3"><div className="min-h-40 rounded-3xl bg-slate-900 p-5 text-white"><p className="text-xs font-extrabold uppercase text-white/60">Bakiye</p><p className="mt-3 text-3xl font-black">{currency.format(finance.balanceCents / 100)}</p></div><div className={panelClass}><p className="text-xs font-extrabold uppercase text-slate-500">Toplam gelir</p><p className="mt-3 text-3xl font-black text-emerald-700">{currency.format(finance.incomeCents / 100)}</p></div><div className={panelClass}><p className="text-xs font-extrabold uppercase text-slate-500">Toplam gider</p><p className="mt-3 text-3xl font-black text-rose-600">{currency.format(finance.expenseCents / 100)}</p></div></section>
    <section className={`${panelClass} mt-6`}>
      <div className="mb-5">
        <p className={eyebrowClass}>Satış atfı</p>
        <h2 className="mt-1 text-xl font-black text-slate-950">Satışı gerçekte kim yaptı?</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">Bu rakamlar gelir kaydındaki gerçek satıcı seçiminden gelir; kâr paylaşımı seçimiyle karıştırılmaz.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {attributionColumns.map((column) => {
          const totalCents = column.sales.reduce((sum, item) => sum + item.amountCents, 0);
          return <article key={column.id} className="rounded-2xl bg-slate-50 p-4">
            <h3 className="font-black text-slate-900">{column.name}</h3>
            <p className="mt-4 text-xs font-bold text-slate-400">GERÇEK SATIŞ</p>
            <p className="mt-1 font-black text-emerald-700">{column.sales.length} kayıt</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">{currency.format(totalCents / 100)}</p>
          </article>;
        })}
      </div>
      <p className="mt-4 text-xs text-slate-400">Satıcısı seçilmemiş eski gelir: {unassignedSales.length} kayıt · {currency.format(unassignedSales.reduce((sum, item) => sum + item.amountCents, 0) / 100)}.</p>
      <p className="mt-1 text-xs text-slate-400">Şahsi satışlar yalnızca tek satıcının seçildiği kayıtları içerir; birlikte satışlar ayrı kolonda gösterilir.</p>
    </section>
    <ComparisonSection rows={rows} totalSpentCents={finance.expenseCents} totalReceivedCents={finance.incomeCents} action={<SettlementButton suggestion={suggestionForButton} />} />
    <section className={`${panelClass} mt-6`}><div className="mb-5 flex justify-between"><div><p className={eyebrowClass}>Eşitleme geçmişi</p><h2 className="mt-1 text-xl font-black">Transferler</h2></div><span className="text-xs text-slate-400">Güncel fark: {currency.format(Math.abs(Array.from(allFinance.totals.values())[0]?.settlementCents ?? 0) / 100)}</span></div>{settlements.length ? <ul className="divide-y divide-slate-100">{settlements.map((item) => <li key={item.id} className="flex justify-between gap-3 py-3"><div><p className="text-sm font-bold">{item.fromMember.name} → {item.toMember.name}</p><p className="text-xs text-slate-400">{dateFormatter.format(new Date(item.date))} · {item.createdByName}</p></div><p className="font-black text-emerald-700">{currency.format(item.amountCents / 100)}</p></li>)}</ul> : <p className="text-sm text-slate-400">Henüz eşitleme transferi yok.</p>}</section>
  </>;
}

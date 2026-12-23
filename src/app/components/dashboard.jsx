import { today, iso, daysFrom, fmtD, fmtDY, thb, thbK, overOf, bucketOf, BUCKETS, openItems } from '../shared.js';
import { Icon, Section } from './ui.jsx';
import { FlowChart } from './chart.jsx';

export function Dashboard({ st, ents, cash, totAR, totAP, cur, prev, netCF, flow, go, setOpen, AR, AP, setModal }) {
  const overdueAR = AR.filter((e) => e.maxOver > 0 && e.total > 0).sort((a, b) => b.maxOver - a.maxOver);
  const upcomingAP = AP.flatMap((e) => e.items.filter((i) => i.amount - i.paid > 0).map((i) => ({ e, i, d: daysFrom(i.due) })))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);
  const overdueAmt = overdueAR.reduce(
    (a, e) => a + e.items.filter((i) => daysFrom(i.due) < 0).reduce((s, i) => s + i.amount - i.paid, 0),
    0
  );
  const prevNet = prev.in - prev.out;
  const kpis = [
    { l: 'Cash & Bank Balance', v: thb(cash), sub: `${st.banks.length} accounts`, ic: 'Landmark' },
    { l: 'Total AR', my: 'ရရန်ရှိ', v: thb(totAR), sub: `${thbK(overdueAmt)} overdue · ${AR.filter((e) => e.total > 0).length} clients`, ic: 'ArrowDownLeft' },
    { l: 'Total AP', my: 'ပေးရန်ရှိ', v: thb(totAP), sub: `${upcomingAP.filter((x) => x.d <= 7).length} bills due in 7 days`, ic: 'ArrowUpRight' },
    { l: 'Open Invoices', v: String(AR.reduce((a, e) => a + openItems(e).length, 0)), sub: `Across ${AR.length} AR customers`, ic: 'FileText' },
    {
      l: 'Collections (MTD)',
      v: '+' + thb(cur.in),
      sub: `Last month +${thbK(prev.in)}`,
      ic: 'Activity',
    },
  ];
  const coverage = totAP ? cash / totAP : 0;
  const arOpen = AR.flatMap((e) => openItems(e));
  const arTot = arOpen.reduce((a, i) => a + i.amount - i.paid, 0);
  const aging = BUCKETS.map((b) => ({
    b,
    v: arOpen.filter((i) => bucketOf(overOf(i)) === b).reduce((a, i) => a + i.amount - i.paid, 0),
  }));
  const AG_COL = {
    Current: '#1E5670',
    '1–30 days': '#7FA9B9',
    '31–60 days': '#C9A562',
    '61–90 days': '#B8742F',
    '90+ days': '#B43C3C',
  };
  const accent = ['#16382B', '#1E5670', '#B43C3C', '#B8924A', '#1B6B4A'];

  return (
    <div className="space-y-5">
      <section className="statement rounded-2xl overflow-hidden">
        <div className="grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="p-5 md:p-7">
            <div className="text-[13px] text-[#C9D6CF]">Treasury & receivables brief, {fmtDY(iso(today))}</div>
            <h1 className="font-serif font-semibold text-[30px] md:text-[40px] leading-[1.08] mt-2 text-white" style={{ textWrap: 'balance' }}>
              {ents.length === 0
                ? 'Ready for your PEAK invoice report'
                : totAP > 0
                ? `Cash covers payables ${coverage.toFixed(1)} times over`
                : `${thbK(totAR)} total receivables across ${AR.filter((e) => e.total > 0).length} active clients`}
            </h1>
            <p className="text-[15px] text-[#DCE5E0] mt-3 max-w-[60ch]">
              {ents.length === 0 ? (
                <>
                  Upload your PEAK Invoice Report Excel file in the{' '}
                  <button className="underline text-white font-semibold" onClick={() => go('sources')}>
                    Data
                  </button>{' '}
                  tab to populate the database.
                </>
              ) : overdueAmt > 0 ? (
                `${thb(overdueAmt)} of receivables is past due across ${overdueAR.length} ${overdueAR.length === 1 ? 'client' : 'clients'}.`
              ) : (
                'No receivables are currently past due.'
              )}
            </p>
          </div>
          <div className="border-t md:border-t-0 md:border-l rule p-5 md:p-7 grid grid-cols-2 md:grid-cols-1 gap-4 content-center">
            <div>
              <div className="text-[13px] text-[#C9D6CF]">Total Receivable (AR)</div>
              <div className="num text-[28px] font-semibold text-white">{thbK(totAR)}</div>
              <div className="h-1.5 rounded-full bg-white/15 mt-2 overflow-hidden">
                <div className="h-full bg-gold" style={{ width: `${totAR ? Math.min(100, ((totAR - overdueAmt) / totAR) * 100) : 0}%` }}></div>
              </div>
            </div>
            <div>
              <div className="text-[13px] text-[#C9D6CF]">Overdue exposure</div>
              <div className="num text-[28px] font-semibold text-[#F3D9A8]">{thbK(overdueAmt)}</div>
              <div className="text-[12px] text-[#C9D6CF] mt-1">
                {totAR ? `${Math.round((overdueAmt / totAR) * 100)}% of total AR` : 'No receivables'}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {kpis.map((k, i) => (
          <div
            key={k.l}
            className={`bg-card border border-line rounded-xl shadow-card p-4 border-t-[3px] ${i === 0 ? 'col-span-2 lg:col-span-1' : ''}`}
            style={{ borderTopColor: accent[i] }}
          >
            <div className="flex items-start gap-2 text-[13px] text-ink2">
              <span className="w-7 h-7 rounded-lg bg-inset grid place-items-center shrink-0" style={{ color: accent[i] }}>
                <Icon n={k.ic} size={15} />
              </span>
              <span className="leading-tight pt-0.5">
                {k.l}
                {k.my && <span className="my block text-[12px] text-faint">{k.my}</span>}
              </span>
            </div>
            <div className="num font-bold text-[clamp(20px,5.2vw,24px)] mt-2 text-ink">{k.v}</div>
            <div className="text-[12px] text-ink2 mt-0.5">{k.sub}</div>
          </div>
        ))}
      </div>

      {arTot > 0 && (
        <section className="bg-card border border-line rounded-xl shadow-card p-4" aria-label="AR aging">
          <div className="flex items-baseline justify-between gap-2 mb-2">
            <h2 className="font-semibold text-[15px]">Receivables by days overdue</h2>
            <span className="num text-[13px] text-ink2">{thb(arTot)}</span>
          </div>
          <div className="flex h-3 rounded-full overflow-hidden bg-inset">
            {aging
              .filter((a) => a.v > 0)
              .map((a) => (
                <div key={a.b} title={`${a.b}: ${thb(a.v)}`} style={{ width: `${(a.v / arTot) * 100}%`, background: AG_COL[a.b] }}></div>
              ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-2 mt-3">
            {aging.map((a) => (
              <div key={a.b} className="text-[12px]">
                <div className="flex items-center gap-1.5 text-ink2">
                  <i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: AG_COL[a.b] }}></i>
                  {a.b}
                </div>
                <div className="num text-[14px] font-semibold text-ink">
                  {thbK(a.v)} <span className="text-ink2 font-normal">{Math.round((a.v / arTot) * 100)}%</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
        <Section
          title="Recorded collections vs AP payments"
          right={
            <div className="flex gap-3 text-[12px] text-muted">
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm bg-mint inline-block"></i>Collected
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm bg-coral inline-block"></i>AP Paid
              </span>
            </div>
          }
        >
          <FlowChart flow={flow} />
          <div className="grid grid-cols-3 gap-2 mt-2 text-[13px]">
            <div>
              <div className="text-muted">In (MTD)</div>
              <div className="num font-semibold text-mint">{thbK(cur.in)}</div>
            </div>
            <div>
              <div className="text-muted">Out (MTD)</div>
              <div className="num font-semibold text-coral">{thbK(cur.out)}</div>
            </div>
            <div>
              <div className="text-muted">Net (MTD)</div>
              <div className={`num font-semibold ${netCF >= 0 ? 'text-mint' : 'text-coral'}`}>{thbK(netCF)}</div>
            </div>
          </div>
        </Section>
        <Section title="Cash & bank accounts">
          <ul className="divide-y divide-line">
            {st.banks.map((b) => (
              <li key={b.id}>
                <button
                  onClick={() => setModal({ kind: 'bank', bid: b.id })}
                  className="w-full text-left py-2.5 flex items-center justify-between gap-2 min-h-[44px]"
                >
                  <div>
                    <div className="font-medium text-[14px]">{b.name}</div>
                    <div className="text-[12px] text-muted">{b.no}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="num font-semibold">{thb(b.bal)}</span>
                    <Icon n="Pencil" size={14} className="text-muted" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <button
            onClick={() => setModal({ kind: 'bank' })}
            className="mt-1 text-[13px] text-mint font-semibold min-h-[40px] inline-flex items-center gap-1"
          >
            <Icon n="Plus" size={15} />
            Add account
          </button>
          <div className="flex justify-between pt-2 border-t border-line mt-1 font-semibold">
            <span>Total</span>
            <span className="num text-mint">{thb(cash)}</span>
          </div>
        </Section>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Section
          title="Overdue AR collections (Top priority)"
          right={
            <button onClick={() => go('calls')} className="text-[13px] text-mint font-semibold">
              Call queue →
            </button>
          }
        >
          <ul className="space-y-1">
            {overdueAR.slice(0, 6).map((e) => (
              <li key={e.id}>
                <button onClick={() => setOpen(e.id)} className="w-full text-left flex items-center gap-3 py-1.5 min-h-[44px]">
                  <div
                    className={`num w-14 shrink-0 text-center rounded-lg py-1 text-[13px] font-bold ${
                      e.maxOver > 30 ? 'bg-coralt text-coral' : 'bg-ambert text-amber'
                    }`}
                  >
                    {e.maxOver}d
                  </div>
                  <div className="flex-1 text-[13px]">
                    <div className="font-medium truncate">{e.name}</div>
                    <div className="text-muted">
                      {e.kind} · {e.status}
                    </div>
                  </div>
                  <div className="num text-[14px] font-semibold">{thbK(e.total)}</div>
                </button>
              </li>
            ))}
            {!overdueAR.length && <li className="text-muted text-[13px] py-3">No overdue receivables.</li>}
          </ul>
        </Section>
        <Section
          title="Upcoming AP due"
          right={
            <button onClick={() => go('ledger')} className="text-[13px] text-mint font-semibold">
              All →
            </button>
          }
        >
          <ul className="space-y-1">
            {upcomingAP.map(({ e, i, d }) => (
              <li key={i.id}>
                <button onClick={() => setOpen(e.id)} className="w-full text-left flex items-center gap-3 py-1.5 min-h-[44px]">
                  <div
                    className={`num w-14 shrink-0 text-center rounded-lg py-1 text-[13px] font-bold ${
                      d < 0 ? 'bg-coralt text-coral' : d <= 7 ? 'bg-ambert text-amber' : 'bg-inset'
                    }`}
                  >
                    {d < 0 ? `${-d}d late` : d === 0 ? 'Today' : `${d}d`}
                  </div>
                  <div className="flex-1 text-[13px]">
                    <div className="font-medium truncate">{e.name}</div>
                    <div className="text-muted">
                      {i.ref} · due {fmtD(i.due)}
                    </div>
                  </div>
                  <div className="num text-[14px] font-semibold">{thbK(i.amount - i.paid)}</div>
                </button>
              </li>
            ))}
            {!upcomingAP.length && <li className="text-muted text-[13px] py-3">No payables recorded.</li>}
          </ul>
        </Section>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { thb, thbK } from '../shared.js';
import { Icon, Pill, Btn } from './ui.jsx';

export function Ledger({ ents, onOpen, setModal }) {
  const [q, setQ] = useState('');
  const [side, setSide] = useState('AR');
  const [f, setF] = useState('All');
  const list = ents
    .filter(
      (e) =>
        e.type === side &&
        (f === 'All' || e.status === f) &&
        (e.name + e.contact + (e.taxId || '')).toLowerCase().includes(q.toLowerCase())
    )
    .sort(
      (a, b) =>
        ({ Overdue: 0, 'Follow-up Needed': 1, Active: 2, Settled: 3 }[a.status] -
          { Overdue: 0, 'Follow-up Needed': 1, Active: 2, Settled: 3 }[b.status]) || b.total - a.total
    );
  const sum = list.reduce((a, e) => ({ t: a.t + e.total, l: a.l + e.left, p: a.p + e.paid }), { t: 0, l: 0, p: 0 });

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <h1 className="font-serif font-semibold text-[32px] leading-tight text-forest">Client & vendor ledger</h1>
        {side === 'AR' && (
          <Btn icon="FileDown" onClick={() => setModal({ kind: 'download', what: 'all' })}>
            Download all receivables
          </Btn>
        )}
      </div>
      <div className="grid grid-cols-2 bg-inset rounded-2xl p-1">
        {[
          ['AR', 'Receivables', 'ရရန်ရှိ'],
          ['AP', 'Payables', 'ပေးရန်ရှိ'],
        ].map(([k, l, m]) => (
          <button
            key={k}
            onClick={() => setSide(k)}
            className={`min-h-[44px] rounded-xl font-semibold text-[14px] ${
              side === k ? 'bg-white text-forest shadow-card' : 'text-muted'
            }`}
          >
            {l} <span className="my font-normal">{m}</span>
          </button>
        ))}
      </div>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">
          <Icon n="Search" size={17} />
        </span>
        <input
          placeholder="Search company, contact or Tax ID"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ paddingLeft: 38 }}
        />
      </div>
      <div className="flex gap-2 overflow-x-auto noscroll pb-1">
        {['All', 'Overdue', 'Follow-up Needed', 'Active', 'Settled'].map((s) => (
          <button
            key={s}
            onClick={() => setF(s)}
            className={`shrink-0 min-h-[38px] px-3 rounded-full text-[13px] font-semibold border ${
              f === s ? 'bg-forest text-white border-forest' : 'border-line text-muted bg-white'
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-[13px] bg-card border border-line rounded-xl shadow-card p-3">
        <div>
          <div className="text-muted">Total due</div>
          <div className="num font-bold text-[16px]">{thbK(sum.t)}</div>
        </div>
        <div>
          <div className="text-muted">{side === 'AR' ? 'Receivable left' : 'Principal left'}</div>
          <div className="num font-bold text-[16px]">{thbK(sum.l)}</div>
        </div>
        <div>
          <div className="text-muted">Paid</div>
          <div className="num font-bold text-[16px] text-mint">{thbK(sum.p)}</div>
        </div>
      </div>
      <ul className="grid md:grid-cols-2 gap-3">
        {list.map((e) => {
          const pct = Math.round((e.paid / (e.paid + e.total || 1)) * 100);
          const bar = { Overdue: '#B43C3C', 'Follow-up Needed': '#B8924A', Active: '#1E5670', Settled: '#1B6B4A' }[e.status];
          return (
            <li key={e.id}>
              <button
                onClick={() => onOpen(e.id)}
                className="w-full text-left bg-card border border-line border-l-4 shadow-card hover:border-[#B9C4BE] rounded-xl p-4 transition-colors"
                style={{ borderLeftColor: bar }}
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 shrink-0 rounded-lg grid place-items-center bg-inset text-forest">
                    <Icon n={e.kind === 'Hospital' ? 'Hospital' : e.kind === 'Government' ? 'Landmark' : 'Building2'} size={17} />
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold leading-snug">{e.name}</div>
                    <div className="text-[12px] text-ink2">
                      {e.items.length} {e.type === 'AR' ? (e.items.length === 1 ? 'invoice' : 'invoices') : 'bills'} · terms{' '}
                      {e.creditTerms}d · via {e.source}
                    </div>
                  </div>
                  <Pill s={e.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-line text-[12px]">
                  <div>
                    <div className="text-ink2">Total due</div>
                    <div className="num font-bold text-[15px]">{thb(e.total)}</div>
                  </div>
                  <div>
                    <div className="text-ink2">{e.type === 'AR' ? 'Receivable' : 'Principal'}</div>
                    <div className="num font-semibold text-[14px]">{thb(e.left)}</div>
                  </div>
                  <div>
                    <div className="text-ink2">Paid</div>
                    <div className="num font-semibold text-[14px] text-mint">{thb(e.paid)}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-3">
                  <div className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
                    <div className="h-full bg-mint" style={{ width: `${pct}%` }}></div>
                  </div>
                  <span className="num text-[12px] text-ink2">{pct}% settled</span>
                </div>
              </button>
            </li>
          );
        })}
        {!list.length && <li className="text-muted text-center py-10">No records match this filter.</li>}
      </ul>
    </div>
  );
}

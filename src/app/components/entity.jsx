import { daysFrom, fmtD, thb, OUT_STYLE } from '../shared.js';
import { Icon, Pill, Btn, Section } from './ui.jsx';

export function EntityView({ e, st, onClose, setModal, openInv }) {
  const calls = st.calls.filter((c) => c.eid === e.id);
  return (
    <div className="fixed inset-0 z-40 bg-ground overflow-y-auto">
      <div className="max-w-[760px] mx-auto px-4 pb-10" style={{ paddingTop: 'calc(env(safe-area-inset-top,0px) + 12px)' }}>
        <div className="flex items-center gap-2 mb-3">
          <button onClick={onClose} className="w-11 h-11 rounded-xl bg-inset grid place-items-center" aria-label="Back">
            <Icon n="ArrowLeft" />
          </button>
          <div className="text-muted text-[13px]">{e.type === 'AR' ? 'Receivable · ရရန်ရှိ' : 'Payable · ပေးရန်ရှိ'}</div>
        </div>
        <div className="statement rounded-2xl p-5 md:p-6 shadow-paper">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-serif font-semibold text-[28px] leading-tight text-white">{e.name}</h2>
              <button
                onClick={() => setModal({ kind: 'contact', eid: e.id })}
                className="text-[13px] text-[#C9D6CF] mt-1 inline-flex items-center gap-1.5 min-h-[32px] text-left"
              >
                {e.contact} · <span className="num">{e.phone}</span>
                {e.email ? <> · {e.email}</> : ''}
                <Icon n="Pencil" size={13} />
              </button>
            </div>
            <Pill s={e.status} />
          </div>
          <div className="mt-5 pt-4 border-t rule text-[13px] text-[#C9D6CF]">Total due</div>
          <div className="num font-bold text-[clamp(30px,9vw,44px)] leading-none mt-1">{thb(e.total)}</div>
          <div className="grid grid-cols-3 gap-2 mt-5 text-[12px]">
            <div>
              <div className="text-[#C9D6CF]">{e.type === 'AR' ? 'Receivable left' : 'Principal left'}</div>
              <div className="num font-semibold text-[15px]">{thb(e.left)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Unpaid fees</div>
              <div className="num font-semibold text-[15px] text-[#F3D9A8]">{thb(e.fees || 0)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Total paid</div>
              <div className="num font-semibold text-[15px] text-[#9FD8BA]">{thb(e.paid)}</div>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
          <Btn kind="primary" icon="Plus" onClick={() => setModal({ kind: 'add', eid: e.id })}>
            {e.type === 'AR' ? 'Add Invoice' : 'Add Bill'}
          </Btn>
          <Btn icon="BadgeCheck" onClick={() => setModal({ kind: 'pay', eid: e.id })}>
            Record Payment
          </Btn>
          <Btn icon="PhoneCall" onClick={() => setModal({ kind: 'call', eid: e.id })}>
            Log Follow-up
          </Btn>
          <Btn icon="Download" onClick={() => setModal({ kind: 'download', what: 'statement', eid: e.id })}>
            Export Statement
          </Btn>
        </div>
        <Section title={e.type === 'AR' ? 'Invoices' : 'Bills'} className="mt-4">
          <ul className="divide-y divide-line">
            {[...e.items]
              .sort((a, b) => (a.due < b.due ? 1 : -1))
              .map((i) => {
                const l = i.amount - i.paid,
                  d = daysFrom(i.due);
                return (
                  <li key={i.id} className="py-2.5 flex items-center gap-3">
                    <div className="flex-1 text-[13px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => openInv(i.ref)}
                          className="text-mint font-semibold hover:underline underline-offset-2 inline-flex items-center gap-1"
                        >
                          {i.ref}
                          <Icon n="FileText" size={13} />
                        </button>
                        {i.peakUrl && (
                          <a
                            href={i.peakUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] bg-goldt text-amber font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                          >
                            PEAK Doc <Icon n="ExternalLink" size={11} />
                          </a>
                        )}
                      </div>
                      <div className="text-muted">
                        Issued {fmtD(i.date)} · due {fmtD(i.due)}
                        {i.note ? ` · ${i.note}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="num font-semibold text-[14px]">{thb(l)}</div>
                      <div className={`text-[12px] ${l <= 0 ? 'text-mint' : d < 0 ? 'text-coral' : 'text-muted'}`}>
                        {l <= 0 ? 'Paid' : d < 0 ? `${-d}d overdue` : d === 0 ? 'Due today' : `in ${d}d`}
                      </div>
                    </div>
                  </li>
                );
              })}
          </ul>
        </Section>
        {e.type === 'AR' && (
          <Section title="Follow-up history" className="mt-4">
            {calls.length ? (
              <ul className="space-y-3">
                {calls.map((c) => (
                  <li key={c.id} className="text-[13px]">
                    <div className="flex justify-between gap-2">
                      <span className={`font-semibold ${OUT_STYLE[c.outcome]}`}>{c.outcome}</span>
                      <span className="text-muted">
                        {fmtD(c.date)} · {c.by}
                      </span>
                    </div>
                    <div className="text-ink2">{c.note}</div>
                    <div className="text-muted">Next follow-up {fmtD(c.next)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted text-[13px]">No calls logged yet.</p>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { rel, daysFrom, fmtD, fmtDY, thb, thbK, OUTCOMES, OUT_STYLE, ageOf, overOf, openItems, followupRows } from '../shared.js';
import { Icon, Btn } from './ui.jsx';
import { EmailView } from './email-view.jsx';

export function Calls({ st, ents, logCall, saveContact, saveTenantSettings, setMailCfgLocal, say, onOpen, setModal, openInv }) {
  const [view, setView] = useState('company');
  const [q, setQ] = useState('');
  const [onlyOver, setOnlyOver] = useState(true);
  const [draft, setDraft] = useState({});

  const lastCall = (eid) => st.calls.find((c) => c.eid === eid);
  const queue = ents
    .filter((e) => e.type === 'AR' && e.total > 0 && e.maxOver > 0)
    .map((e) => {
      const lc = lastCall(e.id);
      return { ...e, lc, nextD: lc ? daysFrom(lc.next) : -999 };
    })
    .filter((e) => (e.name + e.contact).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.nextD > 0) - (b.nextD > 0) || b.maxOver - a.maxOver);

  const dueNow = queue.filter((x) => x.nextD <= 0).length;
  const inv = followupRows(ents, st.calls).filter(
    (r) => (!onlyOver || r.over > 0) && (r.e.name + r.i.ref + r.e.contact).toLowerCase().includes(q.toLowerCase())
  );

  const d = (id, k, v) => setDraft((o) => ({ ...o, [id]: { ...(o[id] || {}), [k]: v } }));
  const save = async (x0) => {
    const x = { outcome: OUTCOMES[0], next: rel(3), note: '', ...draft[x0.id] };
    await logCall(x0.id, {
      ...x,
      cref: openItems(x0)
        .filter((i) => overOf(i) > 0)
        .map((i) => i.ref)
        .join(', '),
    });
    setDraft((o) => ({ ...o, [x0.id]: undefined }));
  };

  const promised = queue.filter((x) => x.lc && x.lc.outcome === 'Called - Promised to Pay').reduce((a, x) => a + x.total, 0);

  const Contact = ({ e }) => (
    <div className="text-[13px] mt-1.5 space-y-0.5">
      <div className="flex items-center gap-1.5 text-ink2">
        <Icon n="User" size={14} />
        {e.contact && e.contact !== '—' ? e.contact : <span className="text-muted">No contact person</span>}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <Icon n="Phone" size={14} className="text-muted" />
        {/\d{3,}/.test(e.phone || '') ? (
          <a className="num text-mint font-semibold" href={`tel:${e.phone.replace(/[^\d+]/g, '')}`}>
            {e.phone}
          </a>
        ) : (
          <span className="text-muted">No phone</span>
        )}
        <span className="text-line">|</span>
        <Icon n="Mail" size={14} className="text-muted" />
        {e.email ? <span className="break-all">{e.email}</span> : <span className="text-muted">No email</span>}
        {(!/\d{3,}/.test(e.phone || '') || !e.email) && (
          <button onClick={() => setModal({ kind: 'contact', eid: e.id })} className="text-mint font-semibold ml-1 min-h-[32px]">
            Add
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <h1 className="font-serif font-semibold text-[32px] leading-tight text-forest">
        {dueNow} call{dueNow !== 1 ? 's' : ''} to make today
      </h1>
      <div className="grid grid-cols-3 gap-2 text-[13px]">
        <div className="bg-card border border-line rounded-xl shadow-card p-3">
          <div className="text-muted">Companies</div>
          <div className="num font-bold text-[18px]">{queue.length}</div>
        </div>
        <div className="bg-card border border-line rounded-xl shadow-card p-3">
          <div className="text-muted">Overdue value</div>
          <div className="num font-bold text-[18px] text-coral">{thbK(queue.reduce((a, x) => a + x.total, 0))}</div>
        </div>
        <div className="bg-card border border-line rounded-xl shadow-card p-3">
          <div className="text-muted">Promised</div>
          <div className="num font-bold text-[18px] text-mint">{thbK(promised)}</div>
        </div>
      </div>

      <div className="grid grid-cols-4 bg-inset rounded-2xl p-1">
        {[
          ['company', 'Company'],
          ['invoice', 'Invoice'],
          ['email', 'Email'],
          ['log', 'Log'],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            className={`min-h-[44px] rounded-xl font-semibold text-[14px] ${
              view === k ? 'bg-white text-forest shadow-card' : 'text-muted'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {view !== 'log' && view !== 'email' && (
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <Icon n="Search" size={17} />
            </span>
            <input
              placeholder="Search company, invoice or contact"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ paddingLeft: 38 }}
            />
          </div>
          <Btn icon="Download" onClick={() => setModal({ kind: 'download', what: 'followup', onlyOver })}>
            <span className="hidden sm:inline">Download list</span>
          </Btn>
        </div>
      )}

      {view === 'company' && (
        <ul className="grid lg:grid-cols-2 gap-3">
          {queue.map((x0) => {
            const x = { outcome: x0.lc ? x0.lc.outcome : OUTCOMES[0], next: rel(3), note: '', ...draft[x0.id] };
            const over = openItems(x0)
              .filter((i) => overOf(i) > 0)
              .sort((a, b) => overOf(b) - overOf(a));
            return (
              <li
                key={x0.id}
                className={`bg-card border border-line rounded-xl shadow-card p-4 ${x0.nextD <= 0 ? 'border-l-4 border-l-gold' : ''}`}
              >
                <div className="flex items-start gap-3">
                  <button onClick={() => onOpen(x0.id)} className="flex-1 text-left font-semibold leading-snug">
                    {x0.name}
                  </button>
                  <div className="text-right">
                    <div className="num font-bold">{thb(x0.total)}</div>
                    <div className={`text-[12px] font-semibold ${x0.maxOver > 30 ? 'text-coral' : 'text-amber'}`}>
                      {x0.maxOver} days overdue
                    </div>
                  </div>
                </div>
                <Contact e={x0} />
                <div className="mt-2.5 bg-inset rounded-xl divide-y divide-line">
                  {over.slice(0, 4).map((i) => (
                    <div key={i.id} className="flex items-center gap-2 px-3 py-1.5 text-[13px]">
                      <button onClick={() => openInv(i.ref)} className="text-mint font-semibold hover:underline">
                        {i.ref}
                      </button>
                      <span className="text-muted">aging {ageOf(i)}d</span>
                      <span className="flex-1"></span>
                      <span className="num">{thb(i.amount - i.paid)}</span>
                    </div>
                  ))}
                  {over.length > 4 && (
                    <button onClick={() => onOpen(x0.id)} className="w-full text-left px-3 py-1.5 text-[12px] text-mint font-semibold">
                      +{over.length - 4} more invoices
                    </button>
                  )}
                </div>
                <div className="text-[12px] text-muted mt-2">
                  {x0.lc ? (
                    <>
                      Last: <span className={OUT_STYLE[x0.lc.outcome]}>{x0.lc.outcome}</span> · {fmtD(x0.lc.date)} ·{' '}
                      {x0.nextD <= 0 ? (
                        <span className="text-amber font-semibold">
                          follow-up due {x0.nextD === 0 ? 'today' : `${-x0.nextD}d ago`}
                        </span>
                      ) : (
                        `next ${fmtD(x0.lc.next)}`
                      )}
                    </>
                  ) : (
                    <span className="text-amber font-semibold">Never called</span>
                  )}
                </div>
                <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 mt-2.5">
                  <select value={x.outcome} onChange={(ev) => d(x0.id, 'outcome', ev.target.value)}>
                    {OUTCOMES.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                  <input type="date" value={x.next} onChange={(ev) => d(x0.id, 'next', ev.target.value)} />
                </div>
                <div className="flex gap-2 mt-2">
                  <input placeholder="Quick note" value={x.note} onChange={(ev) => d(x0.id, 'note', ev.target.value)} />
                  <Btn kind="primary" icon="Check" onClick={() => save(x0)}>
                    Log
                  </Btn>
                </div>
              </li>
            );
          })}
          {!queue.length && <li className="text-muted text-center py-10">No overdue receivables.</li>}
        </ul>
      )}

      {view === 'invoice' && (
        <>
          <label className="flex items-center gap-2 text-[14px] min-h-[40px]">
            <input type="checkbox" checked={onlyOver} onChange={(e) => setOnlyOver(e.target.checked)} style={{ width: 20, height: 20 }} />
            Overdue invoices only · {inv.length} invoices · <span className="num">{thb(inv.reduce((a, r) => a + r.rec, 0))}</span>
          </label>
          <ul className="grid lg:grid-cols-2 gap-3">
            {inv.slice(0, 150).map(({ e, i, rec, age, over, lc }) => (
              <li key={i.id} className="bg-card border border-line rounded-xl shadow-card p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <button onClick={() => openInv(i.ref)} className="text-mint font-disp font-bold text-[17px] hover:underline">
                      {i.ref}
                    </button>
                    <br />
                    <button onClick={() => onOpen(e.id)} className="text-left text-[14px] font-medium leading-snug">
                      {e.name}
                    </button>
                  </div>
                  <div className="text-right">
                    <div className="num font-bold">{thb(rec)}</div>
                    <div className={`text-[12px] font-semibold ${over > 60 ? 'text-coral' : over > 0 ? 'text-amber' : 'text-muted'}`}>
                      Aging {age} days
                    </div>
                    <div className="text-[12px] text-muted">{over > 0 ? `${over}d overdue` : 'not due'}</div>
                  </div>
                </div>
                <Contact e={e} />
                <div className="flex items-center justify-between gap-2 mt-2">
                  <div className="text-[12px] text-muted">
                    {lc ? (
                      <>
                        Last: <span className={OUT_STYLE[lc.outcome]}>{lc.outcome}</span> · next {fmtD(lc.next)}
                      </>
                    ) : (
                      'No calls yet'
                    )}
                  </div>
                  <Btn icon="PhoneCall" onClick={() => setModal({ kind: 'call', eid: e.id, ref: i.ref })}>
                    Log call
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {view === 'email' && (
        <EmailView
          st={st}
          ents={ents}
          logCall={logCall}
          saveContact={saveContact}
          saveTenantSettings={saveTenantSettings}
          setMailCfgLocal={setMailCfgLocal}
          say={say}
        />
      )}

      {view === 'log' && (
        <ul className="bg-card border border-line rounded-2xl divide-y divide-line">
          {st.calls.map((c) => {
            const e = ents.find((x) => x.id === c.eid);
            return (
              <li key={c.id} className="p-3.5 text-[13px]">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{e ? e.name : '—'}</span>
                  <span className="text-muted whitespace-nowrap">
                    {fmtD(c.date)} · {c.by}
                  </span>
                </div>
                {c.ref && <div className="text-muted">Invoice: {c.ref}</div>}
                <div className={`font-semibold ${OUT_STYLE[c.outcome]}`}>{c.outcome}</div>
                {c.note && <div className="text-ink2">{c.note}</div>}
                <div className="text-muted">Next follow-up {fmtDY(c.next)}</div>
              </li>
            );
          })}
          {!st.calls.length && <li className="p-6 text-center text-muted">No calls logged yet.</li>}
        </ul>
      )}
    </div>
  );
}

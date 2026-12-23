import { useState } from 'react';
import { today, iso, rel, thb, OUTCOMES, overOf, openItems, safeName, statementSheets, followupRows, followupSheet, allReceivableSheets, exportAs } from '../shared.js';
import { Icon, Btn, Sheet, Field } from './ui.jsx';

export function ActionModal({ modal, st, ents, onClose, addItem, payment, logCall, saveContact, saveBank, say }) {
  if (modal.kind === 'download') return <DownloadSheet modal={modal} st={st} ents={ents} onClose={onClose} say={say} />;
  if (modal.kind === 'bank') {
    const b = st.banks.find((x) => x.id === modal.bid);
    const [f, setF] = useState({ name: b?.name || '', no: b?.no || '', bal: b ? String(b.bal) : '' });
    return (
      <Sheet title={b ? 'Edit bank account' : 'Add bank account'} onClose={onClose}>
        <form
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (!f.name.trim()) return say('Enter account name');
            await saveBank(b?.id, f, false);
            onClose();
          }}
        >
          <Field label="Account name">
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. KBank Current" />
          </Field>
          <Field label="Account no.">
            <input value={f.no} onChange={(e) => setF({ ...f, no: e.target.value })} />
          </Field>
          <Field label="Current balance (THB)">
            <input inputMode="decimal" value={f.bal} onChange={(e) => setF({ ...f, bal: e.target.value.replace(/[^\d.-]/g, '') })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            {b ? (
              <Btn
                kind="danger"
                icon="Trash2"
                onClick={async () => {
                  await saveBank(b.id, f, true);
                  onClose();
                }}
              >
                Remove
              </Btn>
            ) : (
              <Btn onClick={onClose}>Cancel</Btn>
            )}
            <Btn kind="primary" type="submit" icon="Check">
              Save
            </Btn>
          </div>
        </form>
      </Sheet>
    );
  }

  if (modal.kind === 'contact') {
    const e = ents.find((x) => x.id === modal.eid);
    const [f, setF] = useState({
      contact: e.contact === '—' ? '' : e.contact,
      phone: e.phone === '—' ? '' : e.phone,
      email: e.email || '',
      kind: e.kind,
      creditTerms: e.creditTerms || 30,
    });
    return (
      <Sheet title="Contact & credit terms" onClose={onClose}>
        <form
          onSubmit={async (ev) => {
            ev.preventDefault();
            await saveContact(e.id, f);
            onClose();
          }}
        >
          <Field label="Contact person">
            <input value={f.contact} onChange={(x) => setF({ ...f, contact: x.target.value })} />
          </Field>
          <Field label="Phone">
            <input value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} />
          </Field>
          <Field label="Email">
            <input type="email" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} />
          </Field>
          <Field label="Credit terms (days)">
            <input type="number" value={f.creditTerms} onChange={(x) => setF({ ...f, creditTerms: x.target.value })} />
          </Field>
          <Btn kind="primary" type="submit" icon="Check" className="w-full">
            Save
          </Btn>
        </form>
      </Sheet>
    );
  }

  const e = ents.find((x) => x.id === modal.eid);
  const [f, setF] = useState({
    ref: 'INV-' + iso(today).slice(2, 7).replace('-', '') + '-' + Math.floor(100 + Math.random() * 900),
    date: iso(today),
    due: rel(e?.creditTerms || 30),
    amount:
      modal.kind === 'pay' && modal.ref && e
        ? String(
            (() => {
              const it = e.items.find((i) => i.ref === modal.ref);
              return it ? Math.round((it.amount - it.paid) * 100) / 100 : '';
            })()
          )
        : '',
    note: '',
    bank: st.banks[0]?.id || '',
    outcome: OUTCOMES[0],
    next: rel(3),
    cref:
      modal.ref ||
      (e
        ? openItems(e)
            .filter((i) => overOf(i) > 0)
            .map((i) => i.ref)
            .join(', ')
        : ''),
  });

  const submit = async (ev) => {
    ev.preventDefault();
    if (modal.kind === 'add') {
      if (!(+f.amount > 0)) return say('Enter an amount');
      await addItem(e.id, f);
    }
    if (modal.kind === 'pay') {
      if (!(+f.amount > 0)) return say('Enter an amount');
      await payment(e.id, { ...f, target: modal.ref });
    }
    if (modal.kind === 'call') {
      await logCall(e.id, f);
    }
    onClose();
  };

  const title = { add: 'Add invoice', pay: 'Record payment', call: 'Log follow-up call' }[modal.kind];
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="text-[13px] text-muted mb-3">
        {e.name} · balance <span className="num text-ink">{thb(e.total)}</span>
      </div>
      <form onSubmit={submit}>
        {modal.kind === 'add' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Invoice No">
                <input value={f.ref} onChange={(x) => setF({ ...f, ref: x.target.value })} />
              </Field>
              <Field label="Amount (THB)">
                <input inputMode="decimal" value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value.replace(/[^\d.]/g, '') })} />
              </Field>
              <Field label="Issue date">
                <input type="date" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} />
              </Field>
              <Field label="Due date">
                <input type="date" value={f.due} onChange={(x) => setF({ ...f, due: x.target.value })} />
              </Field>
            </div>
            <Field label="Description">
              <input value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} />
            </Field>
          </>
        )}
        {modal.kind === 'pay' && (
          <>
            <Field label="Amount (THB)">
              <input inputMode="decimal" value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value.replace(/[^\d.]/g, '') })} />
            </Field>
            {st.banks.length > 0 && (
              <Field label="Bank account">
                <select value={f.bank} onChange={(x) => setF({ ...f, bank: x.target.value })}>
                  {st.banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({thb(b.bal)})
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
        {modal.kind === 'call' && (
          <>
            <Field label="Outcome">
              <select value={f.outcome} onChange={(x) => setF({ ...f, outcome: x.target.value })}>
                {OUTCOMES.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Field>
            <Field label="Next follow-up">
              <input type="date" value={f.next} onChange={(x) => setF({ ...f, next: x.target.value })} />
            </Field>
            <Field label="Notes">
              <textarea rows={3} value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} />
            </Field>
          </>
        )}
        <Btn kind="primary" type="submit" className="w-full" icon="Check">
          Save
        </Btn>
      </form>
    </Sheet>
  );
}

export function DownloadSheet({ modal, st, ents, onClose, say }) {
  const [fmt, setFmt] = useState('xlsx');
  const [allInv, setAllInv] = useState(false);
  const [onlyOver, setOnlyOver] = useState(modal.onlyOver !== false);
  const e = modal.eid && ents.find((x) => x.id === modal.eid);
  const it = e && modal.ref && e.items.find((i) => i.ref === modal.ref);

  let base,
    sheets,
    title,
    csvIdx = 0;
  if (modal.what === 'invoice' && it) {
    base = `Invoice_${safeName(it.ref)}`;
    title = 'Banyan Partners Co., Ltd.';
    sheets = statementSheets({ ...e, items: [it] }, st.calls, true, st.footer);
  } else if (modal.what === 'statement' && e) {
    base = `Statement_${safeName(e.name)}_${iso(today)}`;
    title = 'Banyan Partners Co., Ltd.';
    sheets = statementSheets(e, st.calls, allInv, st.footer);
  } else if (modal.what === 'followup') {
    const rows = followupRows(ents, st.calls).filter((r) => !onlyOver || r.over > 0);
    base = `Banyan_Followup_${iso(today)}`;
    title = 'Collection follow-up list';
    sheets = followupSheet(rows);
  } else {
    base = `Banyan_Receivables_${iso(today)}`;
    title = 'Accounts receivable by company';
    sheets = allReceivableSheets(ents, st.calls);
    csvIdx = 1;
  }

  return (
    <Sheet title="Download" onClose={onClose}>
      <div className="grid grid-cols-3 gap-2 mb-3">
        {[
          ['xlsx', 'Excel', 'FileSpreadsheet'],
          ['csv', 'CSV', 'FileText'],
          ['pdf', 'PDF', 'FileType'],
        ].map(([k, l, ic]) => (
          <button
            key={k}
            onClick={() => setFmt(k)}
            className={`rounded-xl border p-3 text-left min-h-[76px] ${fmt === k ? 'border-forest bg-mintt' : 'border-line'}`}
          >
            <Icon n={ic} className={fmt === k ? 'text-mint' : 'text-muted'} />
            <div className="font-semibold text-[14px] mt-1">{l}</div>
          </button>
        ))}
      </div>
      {modal.what === 'statement' && (
        <label className="flex items-center gap-2 text-[14px] min-h-[44px]">
          <input type="checkbox" checked={allInv} onChange={(x) => setAllInv(x.target.checked)} style={{ width: 20, height: 20 }} />
          Include paid invoices
        </label>
      )}
      {modal.what === 'followup' && (
        <label className="flex items-center gap-2 text-[14px] min-h-[44px]">
          <input type="checkbox" checked={onlyOver} onChange={(x) => setOnlyOver(x.target.checked)} style={{ width: 20, height: 20 }} />
          Overdue invoices only
        </label>
      )}
      <Btn
        kind="primary"
        icon="Download"
        className="w-full mt-2"
        onClick={() => {
          exportAs(fmt, base, sheets, title, say, csvIdx);
          onClose();
        }}
      >
        Download {fmt.toUpperCase()}
      </Btn>
    </Sheet>
  );
}

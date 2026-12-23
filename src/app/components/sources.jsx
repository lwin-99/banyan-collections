import { useState, useEffect } from 'react';
import { DAY, today, iso, fmtD, thb } from '../shared.js';
import { Icon, Btn, Field, Section } from './ui.jsx';

export function Sources({ tenant, user, ents, refreshAll, saveTenantSettings, syncApi, syncing, say }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [contacts, setContacts] = useState(null);
  const [foot, setFoot] = useState(tenant?.bank_payment_details || '');
  const [terms, setTerms] = useState(tenant?.default_credit_terms_days || 30);
  const [incPaid, setIncPaid] = useState(true);
  const [peakSrc, setPeakSrc] = useState(null);
  const [importing, setImporting] = useState(false);

  const toDate = (v) => {
    if (v == null || v === '') return iso(today);
    if (typeof v === 'number') return iso(Math.round((v - 25569) * DAY));
    const s = String(v).trim();
    const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
    if (m) {
      let y = +m[3];
      if (y < 100) y += 2000;
      if (y > 2400) y -= 543;
      return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    const d = new Date(s);
    return isNaN(d) ? iso(today) : iso(d);
  };

  const findPeak = (wb) => {
    for (const name of wb.SheetNames) {
      const a = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true });
      const h = a.findIndex((r) => {
        const t = r.map((c) => String(c).trim());
        return t.includes('Document No.') && t.includes('Customer Name') && t.includes('Receivable');
      });
      if (h >= 0) return { name, a, h };
    }
    return null;
  };

  const parsePeak = (src, termsDays, includePaid) => {
    const { a, h } = src;
    const H = a[h].map((c) => String(c).trim());
    const ix = (k) => H.indexOf(k);
    const iDoc = ix('Document No.'),
      iDate = ix('Issue Date'),
      iSt = ix('Status'),
      iCus = ix('Customer Name'),
      iDesc = ix('Description'),
      iTot = ix('Grand Total'),
      iRec = ix('Receivable');
    const num = (v) => (typeof v === 'number' ? v : +String(v).replace(/[^\d.-]/g, '') || 0);
    return a
      .slice(h + 1)
      .filter((r) => String(r[iDoc]).trim() && String(r[iCus]).trim())
      .map((r) => {
        const tot = num(r[iTot]),
          rec = num(r[iRec]),
          date = toDate(r[iDate]),
          st = String(iSt >= 0 ? r[iSt] : '').trim();
        const warn =
          /^paid$/i.test(st) && rec > 0
            ? 'PEAK status is Paid but receivable is still open'
            : !/^paid$/i.test(st) && rec <= 0
            ? 'Unpaid status but nothing receivable'
            : '';
        return {
          type: 'AR',
          kind: 'Company',
          entity: String(r[iCus]).trim().replace(/\s+/g, ' '),
          ref: String(r[iDoc]).trim(),
          date,
          due: iso(new Date(date + 'T00:00:00').getTime() + termsDays * DAY),
          amount: tot,
          paid: Math.max(0, Math.round((tot - rec) * 100) / 100),
          note: String(iDesc >= 0 ? r[iDesc] : '').trim().replace(/\s+/g, ' '),
          peak: st || '—',
          warn,
        };
      })
      .filter((r) => r.amount > 0 && !/void|draft|cancel/i.test(r.peak) && (includePaid || r.amount - r.paid > 0.005));
  };

  useEffect(() => {
    if (peakSrc) setRows(parsePeak(peakSrc, terms, incPaid));
  }, [terms, incPaid, peakSrc]);

  const readWB = (wb) => {
    const pk = findPeak(wb);
    if (pk) {
      const r = parsePeak(pk, terms, incPaid);
      setPeakSrc(pk);
      setErr('');
      setRows(r.length ? r : null);
      if (!r.length) setErr('PEAK report found, but it has no invoices to import.');
      return;
    }
    setPeakSrc(null);
    const j = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    const keys = j.length ? Object.keys(j[0]) : [];
    const nk = (k) => k.toLowerCase().replace(/[^a-z]/g, '');
    const kE = keys.find((k) => /mail/.test(nk(k)));
    const kP = keys.find((k) => /phone|tel|mobile/.test(nk(k)));
    const kN =
      keys.find((k) => /^(company|companyname|customer|customername|name|businessname|contactname)$/.test(nk(k))) ||
      keys.find((k) => /company|customer/.test(nk(k)));
    const kC = keys.find((k) => k !== kN && /contactperson|person|attention|attn/.test(nk(k)));

    if (kN && (kE || kP)) {
      const c = j
        .map((r) => ({
          entity: String(r[kN]).trim(),
          contact: kC ? String(r[kC]).trim() : '',
          phone: kP ? String(r[kP]).trim() : '',
          email: kE ? String(r[kE]).trim() : '',
        }))
        .filter((r) => r.entity);
      setRows(null);
      setErr('');
      setContacts(c.length ? c : null);
      return;
    }
    setErr('Unsupported file format. Upload PEAK "Invoice Report" or PEAK Contacts export.');
  };

  const onFile = (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = (e) => {
      try {
        readWB(XLSX.read(new Uint8Array(e.target.result), { type: 'array' }));
      } catch {
        setErr('Could not read Excel file.');
      }
    };
    rd.readAsArrayBuffer(file);
    ev.target.value = '';
  };

  /* Upsert Customers & Invoices directly into Supabase Postgres */
  const commitToSupabase = async () => {
    if (!tenant || !rows?.length) return;
    setImporting(true);
    try {
      const uniqueNames = [...new Set(rows.map((r) => r.entity))];
      const custPayload = uniqueNames.map((name) => ({
        tenant_id: tenant.id,
        type: 'AR',
        kind: 'Company',
        name,
        source: peakSrc ? 'PEAK' : 'Excel',
      }));

      const { data: upsertedCusts, error: cErr } = await supabase
        .from('customers')
        .upsert(custPayload, { onConflict: 'tenant_id,type,name' })
        .select('id, name');
      if (cErr) throw cErr;

      const custMap = new Map(upsertedCusts.map((c) => [c.name.toLowerCase(), c.id]));

      const invPayload = rows.map((r) => ({
        tenant_id: tenant.id,
        customer_id: custMap.get(r.entity.toLowerCase()),
        type: 'AR',
        document_no: r.ref,
        issue_date: r.date,
        due_date: r.due,
        description: r.note || '',
        grand_total: r.amount,
        paid_amount: r.paid,
        receivable_amount: Math.max(0, Math.round((r.amount - r.paid) * 100) / 100),
        peak_status: r.peak || 'Imported',
        has_status_mismatch: Boolean(r.warn),
      }));

      for (let i = 0; i < invPayload.length; i += 250) {
        const chunk = invPayload.slice(i, i + 250);
        const { error: iErr } = await supabase.from('invoices').upsert(chunk, { onConflict: 'tenant_id,type,document_no' });
        if (iErr) throw iErr;
      }

      await refreshAll();
      say(`Synced ${rows.length} invoices to Supabase database`);
      setRows(null);
      setPeakSrc(null);
    } catch (e) {
      console.error(e);
      say('Database import error: ' + e.message);
    } finally {
      setImporting(false);
    }
  };

  const commitContacts = async () => {
    if (!contacts?.length) return;
    setImporting(true);
    const norm = (s) =>
      String(s)
        .toLowerCase()
        .replace(/co\.?,?\s*ltd\.?/g, 'company limited')
        .replace(/[^a-z0-9]/g, '');
    let updated = 0;
    for (const c of contacts) {
      const match = ents.find((e) => e.type === 'AR' && norm(e.name) === norm(c.entity));
      if (match) {
        const patch = {};
        if (c.contact) patch.contact_person = c.contact;
        if (c.phone) patch.phone = c.phone;
        if (c.email) patch.email = c.email;
        await supabase.from('customers').update(patch).eq('id', match.id);
        updated++;
      }
    }
    await refreshAll();
    setContacts(null);
    setImporting(false);
    say(`Updated contacts for ${updated} companies`);
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif font-semibold text-[32px] leading-tight text-forest">Data & PEAK integration</h1>

      <Section
        title="PEAK Open API (Own-Use)"
        right={
          <span
            className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${
              tenant?.peak_connected ? 'bg-mintt text-mint' : 'bg-goldt text-amber'
            }`}
          >
            {tenant?.peak_connected ? '● API Connected' : '● Awaiting PEAK App Code'}
          </span>
        }
      >
        <p className="text-[13px] text-ink2 mb-3">
          Pulls full Thai Tax Invoices, line items, and official <b>doc.peakaccount.com/invoice?emi=...&eti=...</b> links directly into Supabase.
        </p>
        <Btn kind="primary" icon="RefreshCw" onClick={syncApi} disabled={syncing}>
          {syncing ? 'Syncing with PEAK…' : 'Run PEAK API Sync'}
        </Btn>
      </Section>

      <Section title="Import PEAK Excel Reports (Invoices or Contacts)">
        <label
          htmlFor="file-in"
          className="flex flex-col items-center justify-center gap-1 border-2 border-dashed border-line rounded-2xl py-6 cursor-pointer hover:border-forest text-center"
        >
          <Icon n="FileSpreadsheet" size={26} className="text-mint" />
          <span className="font-semibold">Upload PEAK .xlsx or .csv</span>
          <span className="text-[12px] text-muted">
            Supports PEAK "Invoice Report" export & PEAK Contacts export
          </span>
        </label>
        <input id="file-in" type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={onFile} />
        {err && <p className="text-coral text-[13px] mt-2">{err}</p>}
      </Section>

      {rows && (
        <Section
          title={`Preview · ${rows.length} invoices`}
          right={
            <div className="flex gap-2">
              <Btn onClick={() => setRows(null)}>Cancel</Btn>
              <Btn kind="primary" icon="Upload" disabled={importing} onClick={commitToSupabase}>
                {importing ? 'Saving to DB…' : `Import ${rows.length} rows`}
              </Btn>
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-3 mb-3">
            <Field label="Default credit terms (days)">
              <input
                type="number"
                value={terms}
                onChange={(e) => setTerms(Math.max(0, +e.target.value || 0))}
              />
            </Field>
            <label className="flex items-center gap-2 mt-4 text-[14px]">
              <input
                type="checkbox"
                checked={incPaid}
                onChange={(e) => setIncPaid(e.target.checked)}
                style={{ width: 20, height: 20 }}
              />
              Include Paid invoices
            </label>
          </div>
          <div className="overflow-x-auto max-h-[300px]">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-muted text-left border-b border-line">
                  <th className="py-1 pr-2">Customer</th>
                  <th className="pr-2">Doc No.</th>
                  <th className="pr-2">Due</th>
                  <th className="text-right">Open (THB)</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1.5 pr-2">{r.entity}</td>
                    <td className="pr-2">{r.ref}</td>
                    <td className="pr-2">{fmtD(r.due)}</td>
                    <td className="num text-right">{thb(r.amount - r.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {contacts && (
        <Section
          title={`Contacts · ${contacts.length} rows`}
          right={
            <div className="flex gap-2">
              <Btn onClick={() => setContacts(null)}>Cancel</Btn>
              <Btn kind="primary" icon="Upload" disabled={importing} onClick={commitContacts}>
                Update Contacts
              </Btn>
            </div>
          }
        >
          <p className="text-[13px] text-muted">Matches companies by name and updates phone/email in Supabase.</p>
        </Section>
      )}

      <Section title="Statement & Email Payment Details">
        <textarea
          rows={4}
          value={foot}
          onChange={(e) => setFoot(e.target.value)}
          placeholder={'Bank: Kasikornbank\nAccount Name: Banyan Partners Co., Ltd.\nAccount No.: xxx-x-xxxxx-x'}
        />
        <Btn className="mt-2" icon="Check" onClick={() => saveTenantSettings({ bank_payment_details: foot })}>
          Save Payment Details
        </Btn>
      </Section>
    </div>
  );
}

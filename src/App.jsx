import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import * as LucideIcons from 'lucide-react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { supabase } from './lib/supabase';

/* ---------- helpers ---------- */
const DAY = 864e5;
const today = new Date();
today.setHours(0, 0, 0, 0);
const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const rel = (n) => iso(today.getTime() + n * DAY);
const daysFrom = (s) => Math.round((new Date(s + 'T00:00:00') - today) / DAY);
const fmtD = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '–');
const fmtDY = (s) =>
  s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–';
const thb = (n) => '฿' + Math.round(n || 0).toLocaleString('en-US');
const thbK = (n) => {
  const a = Math.abs(n),
    s = n < 0 ? '-' : '';
  return a >= 1e6 ? `${s}฿${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}฿${(a / 1e3).toFixed(0)}K` : `${s}฿${a}`;
};
const uid = () => Math.random().toString(36).slice(2, 9);
const fmtSync = (t) =>
  t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';

function Icon({ n, size = 18, className = '', sw = 2 }) {
  const Comp = LucideIcons[n] || LucideIcons.Circle;
  return <Comp size={size} strokeWidth={sw} className={className} aria-hidden="true" />;
}

/* ---------- derived calculations ---------- */
function calc(e) {
  let left = 0,
    paid = 0,
    maxOver = 0,
    nextDue = null;
  e.items.forEach((i) => {
    const l = Math.max(0, i.amount - i.paid);
    left += l;
    paid += i.paid;
    if (l > 0) {
      const d = -daysFrom(i.due);
      if (d > maxOver) maxOver = d;
      if (!nextDue || i.due < nextDue) nextDue = i.due;
    }
  });
  const total = left + (e.fees || 0);
  let status = 'Active';
  if (total <= 0) status = 'Settled';
  else if (maxOver > 30) status = 'Overdue';
  else if (maxOver > 0) status = 'Follow-up Needed';
  return { left, paid, total, maxOver, nextDue, status };
}

const STATUS_STYLE = {
  Active: 'bg-skyt text-sky',
  Overdue: 'bg-coralt text-coral',
  'Follow-up Needed': 'bg-ambert text-amber',
  Settled: 'bg-mintt text-mint',
};
const OUTCOMES = ['Called - Promised to Pay', 'No Answer', 'Document Requested', 'Disputed', 'Email Reminder Sent'];
const OUT_STYLE = {
  'Called - Promised to Pay': 'text-[#8A6A2E]',
  'No Answer': 'text-muted',
  'Document Requested': 'text-sky',
  Disputed: 'text-coral',
  'Email Reminder Sent': 'text-sky',
};

const ageOf = (i) => Math.max(0, -daysFrom(i.date));
const overOf = (i) => Math.max(0, -daysFrom(i.due));
const bucketOf = (d) =>
  d <= 0 ? 'Current' : d <= 30 ? '1–30 days' : d <= 60 ? '31–60 days' : d <= 90 ? '61–90 days' : '90+ days';
const BUCKETS = ['Current', '1–30 days', '31–60 days', '61–90 days', '90+ days'];
const openItems = (e) => e.items.filter((i) => i.amount - i.paid > 0.005);
const lastCallFor = (calls, eid, ref) => calls.find((c) => c.eid === eid && (!ref || !c.ref || c.ref.includes(ref)));
const dObj = (s) => (s ? new Date(s + 'T00:00:00') : '');
const safeName = (s) =>
  String(s)
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'file';

/* ---------- Browser File Downloads (.xlsx / .csv / .pdf) ---------- */
function triggerBrowserDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveXlsx(filename, sheets, say) {
  const wb = XLSX.utils.book_new();
  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet(s.aoa, { dateNF: 'dd-mmm-yyyy', cellDates: false });
    ws['!cols'] = s.cols.map((w) => ({ wch: w }));
    const r = XLSX.utils.decode_range(ws['!ref']);
    for (let R = r.s.r; R <= r.e.r; R++)
      (s.money || []).forEach((C) => {
        const c = ws[XLSX.utils.encode_cell({ r: R, c: C })];
        if (c && c.t === 'n') c.z = '#,##0.00';
      });
    (s.formulas || []).forEach((x) => {
      ws[x.cell] = { t: 'n', f: x.f, z: x.z };
      const rr = XLSX.utils.decode_range(ws['!ref']),
        cc = XLSX.utils.decode_cell(x.cell);
      rr.e.r = Math.max(rr.e.r, cc.r);
      rr.e.c = Math.max(rr.e.c, cc.c);
      ws['!ref'] = XLSX.utils.encode_range(rr);
    });
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  });
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  triggerBrowserDownload(filename, new Blob([buf]));
  say('Excel file downloaded');
}

function statementSheets(e, calls, allInv, footer) {
  const list = (allInv ? e.items : openItems(e)).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const aoa = [
    ['Banyan Partners Co., Ltd.'],
    ['Statement of Account – Accounts Receivable'],
    [],
    ['Customer', e.name],
    ['Contact person', e.contact === '—' ? '' : e.contact],
    ['Phone', e.phone === '—' ? '' : e.phone],
    ['Email', e.email || ''],
    ['As of', dObj(iso(today))],
    [],
    [
      'Invoice No',
      'Issue Date',
      'Due Date',
      'Description',
      'Grand Total (THB)',
      'Paid (THB)',
      'Receivable (THB)',
      'Aging (days)',
      'Days Overdue',
      'Aging Bucket',
      'Status',
    ],
  ];
  const t = { g: 0, p: 0, r: 0 };
  list.forEach((i) => {
    const rec = Math.max(0, i.amount - i.paid);
    t.g += i.amount;
    t.p += i.paid;
    t.r += rec;
    aoa.push([
      i.ref,
      dObj(i.date),
      dObj(i.due),
      i.note || '',
      i.amount,
      i.paid,
      rec,
      ageOf(i),
      rec > 0 ? overOf(i) : 0,
      rec > 0 ? bucketOf(overOf(i)) : 'Paid',
      rec > 0 ? (overOf(i) > 0 ? 'Overdue' : 'Outstanding') : 'Paid',
    ]);
  });
  aoa.push(['', '', '', 'TOTAL', t.g, t.p, t.r]);
  aoa.push([], ['', '', '', 'Aging summary (receivable)', '', '', 'Amount (THB)']);
  BUCKETS.forEach((b) =>
    aoa.push([
      '',
      '',
      '',
      b,
      '',
      '',
      openItems(e)
        .filter((i) => bucketOf(overOf(i)) === b)
        .reduce((a, i) => a + i.amount - i.paid, 0),
    ])
  );
  if (e.fees) aoa.push(['', '', '', 'Unpaid interest / fees', '', '', e.fees]);
  if (footer && footer.trim()) {
    aoa.push([], ['Payment details']);
    footer.split('\n').forEach((l) => aoa.push([l]));
  }
  return [{ name: 'Statement', aoa, cols: [16, 13, 13, 44, 16, 14, 16, 12, 12, 13, 12], money: [4, 5, 6] }];
}

function followupRows(ents, calls) {
  const rows = [];
  ents
    .filter((e) => e.type === 'AR')
    .forEach((e) =>
      openItems(e).forEach((i) => {
        const lc = lastCallFor(calls, e.id, i.ref);
        rows.push({ e, i, rec: i.amount - i.paid, age: ageOf(i), over: overOf(i), lc });
      })
    );
  return rows.sort((a, b) => b.over - a.over || b.age - a.age);
}

function followupSheet(rows) {
  const aoa = [
    [
      'Invoice No',
      'Company',
      'Contact Person',
      'Phone',
      'Email',
      'Issue Date',
      'Due Date',
      'Aging (days)',
      'Days Overdue',
      'Aging Bucket',
      'Description',
      'Receivable (THB)',
      'Last Call Outcome',
      'Last Call Date',
      'Next Follow-up',
      'Notes',
    ],
  ];
  rows.forEach(({ e, i, rec, age, over, lc }) =>
    aoa.push([
      i.ref,
      e.name,
      e.contact === '—' ? '' : e.contact,
      e.phone === '—' ? '' : e.phone,
      e.email || '',
      dObj(i.date),
      dObj(i.due),
      age,
      over,
      bucketOf(over),
      i.note || '',
      rec,
      lc ? lc.outcome : '',
      lc ? dObj(lc.date) : '',
      lc ? dObj(lc.next) : '',
      lc ? lc.note : '',
    ])
  );
  return [{ name: 'Follow-up', aoa, cols: [15, 38, 24, 15, 28, 13, 13, 11, 11, 12, 40, 15, 24, 13, 13, 40], money: [11] }];
}

function allReceivableSheets(ents, calls) {
  const ar = ents.filter((e) => e.type === 'AR' && openItems(e).length);
  const sum = [
    [
      'Company',
      'Contact Person',
      'Phone',
      'Email',
      'Open Invoices',
      'Receivable (THB)',
      ...BUCKETS.map((b) => b + ' (THB)'),
      'Oldest Aging (days)',
    ],
  ];
  ar.sort((a, b) => b.total - a.total).forEach((e) => {
    const o = openItems(e);
    sum.push([
      e.name,
      e.contact === '—' ? '' : e.contact,
      e.phone === '—' ? '' : e.phone,
      e.email || '',
      o.length,
      o.reduce((a, i) => a + i.amount - i.paid, 0),
      ...BUCKETS.map((b) =>
        o.filter((i) => bucketOf(overOf(i)) === b).reduce((a, i) => a + i.amount - i.paid, 0)
      ),
      Math.max(...o.map(ageOf)),
    ]);
  });
  const n = sum.length;
  sum.push(['TOTAL']);
  const fm = 'EFGHIJK'.split('').map((c) => ({
    cell: `${c}${n + 1}`,
    f: `SUM(${c}2:${c}${n})`,
    z: c === 'E' ? '0' : '#,##0.00',
  }));
  const inv = followupSheet(followupRows(ents, calls))[0];
  inv.name = 'Invoices';
  return [
    { name: 'By Company', aoa: sum, cols: [40, 24, 15, 28, 13, 16, 14, 14, 14, 14, 14, 16], money: [5, 6, 7, 8, 9, 10], formulas: fm },
    inv,
  ];
}

function sheetsToCsv(sheets, idx) {
  const s = sheets[Math.min(idx || 0, sheets.length - 1)];
  const cell = (v) => {
    if (v instanceof Date) return iso(v);
    if (v == null) return '';
    const t = String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '\uFEFF' + s.aoa.map((r) => r.map(cell).join(',')).join('\r\n');
}

const pdfSafe = (v) =>
  String(v == null ? '' : v)
    .replace(/[–—]/g, '-')
    .replace(/฿/g, 'THB ')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n]/g, '?');

function sheetsToPdf(sheets, title) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  sheets.forEach((s, si) => {
    if (si) doc.addPage();
    const money = new Set(s.money || []);
    const fmt = (v, c) =>
      v instanceof Date
        ? fmtDY(iso(v))
        : typeof v === 'number'
        ? money.has(c)
          ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : String(v)
        : pdfSafe(v);
    const aoa = s.aoa;
    const hi = aoa.findIndex((r) => r.filter((c) => c !== '' && c != null).length >= 5);
    let y = 40;
    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    doc.text(pdfSafe(si ? s.name : title), 40, y);
    y += 8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    aoa.slice(0, Math.max(0, hi)).forEach((r) => {
      if (!r.length || (si === 0 && r.length === 1 && pdfSafe(r[0]) === pdfSafe(title))) return;
      y += 13;
      doc.text(r.length >= 2 ? `${pdfSafe(r[0])}:  ${fmt(r[1], 1) || '-'}` : fmt(r[0], 0), 40, y);
    });
    if (hi < 0) return;
    let end = aoa.findIndex((r, k) => k > hi && r.length === 0);
    if (end < 0) end = aoa.length;
    const head = aoa[hi].map(pdfSafe);
    const body = aoa.slice(hi + 1, end).map((r) => head.map((_, c) => fmt(r[c], c)));
    const last = aoa[end - 1];
    if (last && last[0] === 'TOTAL' && last.length === 1) {
      const rows = aoa.slice(hi + 1, end - 1);
      body[body.length - 1] = head.map((_, c) =>
        c === 0
          ? 'TOTAL'
          : (money.has(c) || c === 4) && rows.some((r) => typeof r[c] === 'number')
          ? fmt(
              rows.reduce((a, r) => a + (+r[c] || 0), 0),
              c
            )
          : ''
      );
    }
    autoTable(doc, {
      head: [head],
      body,
      startY: y + 14,
      margin: { left: 40, right: 40 },
      styles: { fontSize: head.length > 12 ? 6.5 : 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [22, 56, 43], textColor: 255 },
      alternateRowStyles: { fillColor: [239, 242, 240] },
      columnStyles: Object.fromEntries([...money].map((c) => [c, { halign: 'right' }])),
      didParseCell: (d) => {
        if (
          (d.section === 'body' && String(d.row.raw[0]).trim() === 'TOTAL') ||
          (d.section === 'body' && String(d.row.raw[3]).trim() === 'TOTAL')
        )
          d.cell.styles.fontStyle = 'bold';
      },
    });
    let yy = doc.lastAutoTable.finalY + 18;
    doc.setFontSize(9);
    aoa.slice(end).forEach((r) => {
      const t = r.map((c, k) => (c === '' || c == null ? null : fmt(c, k))).filter((x) => x != null);
      if (!t.length) {
        yy += 6;
        return;
      }
      if (yy > doc.internal.pageSize.getHeight() - 40) {
        doc.addPage();
        yy = 40;
      }
      doc.text(t.join('   '), 40, yy);
      yy += 13;
    });
  });
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Banyan Partners Co., Ltd.  |  generated ${fmtDY(iso(today))}  |  page ${p} of ${n}`, 40, doc.internal.pageSize.getHeight() - 20);
  }
  return doc.output('blob');
}

function exportAs(fmt, base, sheets, title, say, csvIdx) {
  if (fmt === 'xlsx') return saveXlsx(`${base}.xlsx`, sheets, say);
  if (fmt === 'csv') {
    triggerBrowserDownload(`${base}.csv`, new Blob([sheetsToCsv(sheets, csvIdx)], { type: 'text/csv;charset=utf-8;' }));
    return say('CSV downloaded');
  }
  triggerBrowserDownload(`${base}.pdf`, sheetsToPdf(sheets, title));
  say('PDF downloaded');
}

/* ---------- UI Atoms ---------- */
const Pill = ({ s }) => <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_STYLE[s]}`}>{s}</span>;

function Btn({ children, onClick, kind = 'ghost', icon, className = '', type = 'button', disabled }) {
  const k = {
    primary: 'bg-forest text-white hover:bg-sage',
    ghost: 'bg-white text-ink border border-[#CBD3CE] hover:bg-inset',
    danger: 'bg-coralt text-coral hover:bg-[#F6DCDC]',
  }[kind];
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[44px] px-3.5 rounded-xl font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition disabled:opacity-50 ${k} ${className}`}
    >
      {icon && <Icon n={icon} size={17} />}
      {children}
    </button>
  );
}

function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#111C17]/40 backdrop-blur-sm" onClick={onClose}>
      <div
        className="sheet-enter w-full md:max-w-lg max-h-[92%] overflow-y-auto bg-white border border-line rounded-t-2xl md:rounded-2xl shadow-paper p-4 safe-b"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-serif text-[22px] font-semibold text-forest">{title}</h3>
          <button onClick={onClose} className="w-11 h-11 rounded-xl bg-inset grid place-items-center" aria-label="Close">
            <Icon n="X" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Field = ({ label, children }) => (
  <label className="block mb-3">
    <span className="block text-[13px] text-muted mb-1">{label}</span>
    {children}
  </label>
);

const Section = ({ title, right, children, className = '' }) => (
  <section className={`bg-card border border-line rounded-xl shadow-card p-4 ${className}`}>
    <div className="flex items-center justify-between gap-2 mb-3">
      <h2 className="font-semibold text-[15px]">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

/* ---------- Login Screen ---------- */
function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(err.message);
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-ground flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-line rounded-2xl shadow-paper overflow-hidden">
        <div className="statement p-6 text-center">
          <img
            src="/banyan-logo.png"
            alt="Banyan Partners"
            className="h-12 w-auto mx-auto mb-3 object-contain"
          />
          <h1 className="font-serif text-[26px] font-semibold text-white leading-tight">Banyan Partners</h1>
          <p className="text-[13px] text-[#C9D6CF] mt-1">Treasury & AR Collections Portal</p>
        </div>
        <form onSubmit={handleLogin} className="p-6 space-y-4">
          <Field label="Work Email">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@banyan.asia"
              autoComplete="email"
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </Field>
          {error && <div className="bg-coralt text-coral text-[13px] px-3 py-2 rounded-lg font-medium">{error}</div>}
          <Btn kind="primary" type="submit" icon="LogIn" className="w-full" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in to Workspace'}
          </Btn>
        </form>
      </div>
      <p className="text-[12px] text-ink2 mt-4">Banyan Partners Co., Ltd. · Bangkok, Thailand</p>
    </div>
  );
}

/* ---------- Chart ---------- */
function FlowChart({ flow }) {
  const ref = useRef(null);
  const [W, setW] = useState(340);
  const [hv, setHv] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const H = 210,
    m = { l: 46, r: 8, t: 16, b: 26 };
  const months = flow.map((_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (flow.length - 1 - i), 1);
    return d.toLocaleDateString('en-GB', { month: 'short' });
  });
  const max = Math.max(...flow.flatMap((f) => [f.in, f.out]), 1) * 1.1;
  const top = Math.ceil(max / 500000) * 500000 || 1000000;
  const iw = W - m.l - m.r,
    ih = H - m.t - m.b,
    gw = iw / flow.length,
    bw = Math.min(20, gw * 0.3);
  const y = (v) => m.t + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  const h = hv != null && flow[hv];
  const hx = hv != null ? Math.min(Math.max(m.l + gw * hv + gw / 2 - 80, 0), W - 160) : 0;
  return (
    <div ref={ref} className="w-full relative" onMouseLeave={() => setHv(null)}>
      <svg width={W} height={H} role="img" aria-label="Monthly cash inflows versus AP outflows">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#E2E6E3" />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#54635C">
              {t ? `${t / 1e6}M` : '0'}
            </text>
          </g>
        ))}
        {flow.map((f, i) => {
          const cx = m.l + gw * i + gw / 2;
          const cur = i === flow.length - 1;
          return (
            <g key={i} onMouseEnter={() => setHv(i)} onClick={() => setHv(hv === i ? null : i)} style={{ cursor: 'pointer' }}>
              <rect x={m.l + gw * i} y={m.t} width={gw} height={ih} fill={hv === i ? '#EFF2F0' : 'transparent'} />
              <rect x={cx - bw - 2} y={y(f.in)} width={bw} height={ih + m.t - y(f.in)} rx="3" fill="#1B6B4A" opacity={cur ? 0.55 : 1} />
              <rect x={cx + 2} y={y(f.out)} width={bw} height={ih + m.t - y(f.out)} rx="3" fill="#C24D4D" opacity={cur ? 0.55 : 1} />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill={cur ? '#111C17' : '#54635C'} fontWeight={cur ? 600 : 400}>
                {months[i]}
                {cur ? ' (MTD)' : ''}
              </text>
            </g>
          );
        })}
      </svg>
      {h && (
        <div
          className="absolute top-1 pointer-events-none bg-white border border-line rounded-lg shadow-paper px-3 py-2 text-[12px] w-[160px]"
          style={{ left: hx }}
        >
          <div className="font-semibold text-ink mb-0.5">
            {months[hv]}
            {hv === flow.length - 1 ? ' (MTD)' : ''}
          </div>
          <div className="flex justify-between">
            <span className="text-ink2">In</span>
            <span className="num text-mint font-semibold">{thb(h.in)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink2">Out</span>
            <span className="num text-coral font-semibold">{thb(h.out)}</span>
          </div>
          <div className="flex justify-between border-t border-line mt-1 pt-1">
            <span className="text-ink2">Net</span>
            <span className={`num font-semibold ${h.in - h.out >= 0 ? 'text-mint' : 'text-coral'}`}>
              {(h.in - h.out >= 0 ? '+' : '') + thb(h.in - h.out)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Main App ---------- */
export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [tenant, setTenant] = useState(null);
  const [loadingData, setLoadingData] = useState(false);

  const [entities, setEntities] = useState([]);
  const [banks, setBanks] = useState([]);
  const [calls, setCalls] = useState([]);
  const [mailCfgLocal, setMailCfgLocal] = useState({});

  const [tab, setTab] = useState('dashboard');
  const [open, setOpen] = useState(null);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [inv, setInv] = useState(null);

  const say = (m) => {
    setToast(m);
    clearTimeout(window.__t);
    window.__t = setTimeout(() => setToast(null), 2800);
  };

  /* 1. Auth Session Listener */
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setAuthReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });
    return () => subscription.unsubscribe();
  }, []);

  /* 2. Load Tenant + All Financial Data from Supabase */
  const refreshAll = useCallback(async (userId) => {
    if (!userId) return;
    setLoadingData(true);
    try {
      const { data: tu, error: tuErr } = await supabase
        .from('tenant_users')
        .select('role, tenants(*)')
        .eq('user_id', userId)
        .limit(1)
        .single();

      if (tuErr || !tu?.tenants) {
        console.error('No tenant linked to user:', tuErr);
        setLoadingData(false);
        return;
      }

      const activeTenant = tu.tenants;
      setTenant(activeTenant);
      const tid = activeTenant.id;

      const [custRes, invRes, itemsRes, callsRes, banksRes] = await Promise.all([
        supabase.from('customers').select('*').eq('tenant_id', tid).order('name'),
        supabase.from('invoices').select('*').eq('tenant_id', tid).order('due_date', { ascending: true }),
        supabase.from('invoice_items').select('*').eq('tenant_id', tid).order('line_no'),
        supabase.from('follow_ups').select('*').eq('tenant_id', tid).order('created_at', { ascending: false }),
        supabase.from('bank_accounts').select('*').eq('tenant_id', tid).order('created_at'),
      ]);

      const itemsByInv = new Map();
      (itemsRes.data || []).forEach((it) => {
        if (!itemsByInv.has(it.invoice_id)) itemsByInv.set(it.invoice_id, []);
        itemsByInv.get(it.invoice_id).push(it);
      });

      const invByCust = new Map();
      (invRes.data || []).forEach((iv) => {
        if (!invByCust.has(iv.customer_id)) invByCust.set(iv.customer_id, []);
        invByCust.get(iv.customer_id).push({
          id: iv.id,
          ref: iv.document_no,
          date: iv.issue_date,
          due: iv.due_date,
          amount: Number(iv.grand_total || 0),
          paid: Number(iv.paid_amount || 0),
          note: iv.description || '',
          peak: iv.peak_status || '',
          peakUrl: iv.peak_online_url || '',
          peakId: iv.peak_doc_id || '',
          subtotal: Number(iv.subtotal || 0),
          vatAmount: Number(iv.vat_amount || 0),
          whtAmount: Number(iv.wht_amount || 0),
          lineItems: itemsByInv.get(iv.id) || [],
        });
      });

      const mappedEntities = (custRes.data || []).map((c) => ({
        id: c.id,
        type: c.type,
        kind: c.kind,
        name: c.name,
        taxId: c.tax_id || '',
        branch: c.branch || '00000',
        address: c.address || '',
        contact: c.contact_person || '—',
        phone: c.phone || '—',
        email: c.email || '',
        cc: '',
        source: c.source || 'PEAK',
        fees: Number(c.unpaid_fees || 0),
        creditTerms: c.credit_terms_days || activeTenant.default_credit_terms_days || 30,
        items: invByCust.get(c.id) || [],
      }));

      setEntities(mappedEntities);
      setBanks(
        (banksRes.data || []).map((b) => ({
          id: b.id,
          name: b.name,
          no: b.account_no || '',
          bal: Number(b.balance || 0),
        }))
      );
      setCalls(
        (callsRes.data || []).map((f) => ({
          id: f.id,
          eid: f.customer_id,
          date: f.call_date,
          outcome: f.outcome,
          next: f.next_followup_date || rel(3),
          note: f.notes || '',
          by: f.logged_by_name || 'Staff',
          ref: f.invoice_refs || '',
        }))
      );
    } catch (err) {
      console.error('Error loading Supabase data:', err);
      say('Failed to load database records');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (session?.user?.id) {
      refreshAll(session.user.id);
    }
  }, [session, refreshAll]);

  /* Derived state object compatible with existing UI components */
  const st = useMemo(
    () => ({
      banks,
      provider: 'PEAK',
      apiConnected: tenant?.peak_connected ?? false,
      lastSync: tenant?.peak_last_sync || null,
      entities,
      calls,
      footer: tenant?.bank_payment_details || '',
      mail: {
        from: tenant?.email_from || 'account@banyan.asia',
        cc: tenant?.email_cc || '',
        signName: tenant?.email_signature_name || 'Accounts Team',
        signCo: tenant?.email_signature_company || 'Banyan Partners Co., Ltd. | Banyan.asia',
        signContact: tenant?.email_from || 'account@banyan.asia',
        ...mailCfgLocal,
      },
      flow: [
        { in: 0, out: 0 },
        { in: 0, out: 0 },
        { in: 0, out: 0 },
        { in: 0, out: 0 },
        { in: 0, out: 0 },
        { in: 0, out: 0 },
      ],
      margin: { gross: 0, net: 0, grossPrev: 0, netPrev: 0 },
      schedule: [
        { id: 's1', name: 'PEAK Open API sync', every: 1, last: tenant?.peak_last_sync ? iso(tenant.peak_last_sync) : iso(today) },
        { id: 's2', name: 'Weekly AR / AP review & follow-ups', every: 7, last: iso(today) },
      ],
    }),
    [banks, tenant, entities, calls, mailCfgLocal]
  );

  const ents = useMemo(() => entities.map((e) => ({ ...e, ...calc(e) })), [entities]);
  const cash = banks.reduce((a, b) => a + b.bal, 0);
  const AR = ents.filter((e) => e.type === 'AR'),
    AP = ents.filter((e) => e.type === 'AP');
  const totAR = AR.reduce((a, e) => a + e.total, 0),
    totAP = AP.reduce((a, e) => a + e.total, 0);

  /* Compute 6-month cash inflows from paid invoices */
  const computedFlow = useMemo(() => {
    const arr = Array.from({ length: 6 }, (_, idx) => {
      const d = new Date(today.getFullYear(), today.getMonth() - (5 - idx), 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      let inSum = 0,
        outSum = 0;
      ents.forEach((e) =>
        e.items.forEach((i) => {
          if (i.date?.startsWith(ym) && i.paid > 0) {
            if (e.type === 'AR') inSum += i.paid;
            else outSum += i.paid;
          }
        })
      );
      return { in: inSum, out: outSum };
    });
    return arr;
  }, [ents]);

  const cur = computedFlow[5],
    prev = computedFlow[4];
  const netCF = cur.in - cur.out;

  /* ---------- Supabase Mutations ---------- */
  const syncApi = async () => {
    if (syncing || !tenant) return;
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke('peak-sync', {
        body: { tenant_id: tenant.id },
      });
      if (error) throw error;
      await refreshAll(session.user.id);
      say(data?.message || 'PEAK API synced successfully');
    } catch (err) {
      console.warn('Edge function peak-sync not deployed yet:', err);
      say('PEAK API Edge Function is awaiting your PEAK Application Code');
    } finally {
      setSyncing(false);
    }
  };

  const addItem = async (eid, f) => {
    if (!tenant) return;
    const e = ents.find((x) => x.id === eid);
    const amt = +f.amount;
    const { error } = await supabase.from('invoices').upsert(
      {
        tenant_id: tenant.id,
        customer_id: eid,
        type: e.type,
        document_no: f.ref.trim(),
        issue_date: f.date,
        due_date: f.due,
        description: f.note || '',
        grand_total: amt,
        paid_amount: 0,
        receivable_amount: amt,
        peak_status: 'Awaiting Payment',
      },
      { onConflict: 'tenant_id,type,document_no' }
    );
    if (error) return say('Error adding invoice: ' + error.message);
    await refreshAll(session.user.id);
    say('Invoice added to database');
  };

  const recordPayment = async (eid, f) => {
    if (!tenant) return;
    let amt = +f.amount;
    const e = ents.find((x) => x.id === eid);

    const feePaid = Math.min(e.fees || 0, amt);
    if (feePaid > 0) {
      await supabase
        .from('customers')
        .update({ unpaid_fees: (e.fees || 0) - feePaid })
        .eq('id', eid);
      amt -= feePaid;
    }

    const sorted = [...e.items].sort((a, b) => (b.ref === f.target) - (a.ref === f.target) || (a.due < b.due ? -1 : 1));
    for (const i of sorted) {
      if (amt <= 0) break;
      const left = Math.max(0, i.amount - i.paid);
      if (left <= 0) continue;
      const payHere = Math.min(left, amt);
      const newPaid = Math.round((i.paid + payHere) * 100) / 100;
      const newRec = Math.max(0, Math.round((i.amount - newPaid) * 100) / 100);
      await supabase
        .from('invoices')
        .update({
          paid_amount: newPaid,
          receivable_amount: newRec,
          peak_status: newRec <= 0 ? 'Paid' : i.peak,
        })
        .eq('id', i.id);
      amt -= payHere;
    }

    const bank = banks.find((b) => b.id === f.bank) || banks[0];
    if (bank) {
      const delta = e.type === 'AR' ? +f.amount : -+f.amount;
      await supabase
        .from('bank_accounts')
        .update({ balance: bank.bal + delta })
        .eq('id', bank.id);
    }

    await refreshAll(session.user.id);
    say(`Payment ${thb(+f.amount)} recorded`);
  };

  const logCall = async (eid, f) => {
    if (!tenant) return;
    const staffName = session.user.email.split('@')[0];
    const { error } = await supabase.from('follow_ups').insert({
      tenant_id: tenant.id,
      customer_id: eid,
      invoice_refs: f.cref || '',
      call_date: iso(today),
      outcome: f.outcome,
      next_followup_date: f.next || null,
      notes: f.note || '',
      logged_by_user_id: session.user.id,
      logged_by_name: f.by || staffName,
    });
    if (error) return say('Error saving follow-up: ' + error.message);
    await refreshAll(session.user.id);
    say('Follow-up saved to database');
  };

  const saveContact = async (eid, f) => {
    const { error } = await supabase
      .from('customers')
      .update({
        contact_person: f.contact || null,
        phone: f.phone || null,
        email: f.email || null,
        kind: f.kind,
        credit_terms_days: f.creditTerms ? +f.creditTerms : null,
      })
      .eq('id', eid);
    if (error) return say('Error saving contact');
    await refreshAll(session.user.id);
    say('Contact updated');
  };

  const saveBank = async (bid, f, remove = false) => {
    if (!tenant) return;
    if (remove && bid) {
      await supabase.from('bank_accounts').delete().eq('id', bid);
      await refreshAll(session.user.id);
      return say('Bank account removed');
    }
    if (bid) {
      await supabase
        .from('bank_accounts')
        .update({ name: f.name, account_no: f.no, balance: +f.bal || 0 })
        .eq('id', bid);
    } else {
      await supabase
        .from('bank_accounts')
        .insert({ tenant_id: tenant.id, name: f.name, account_no: f.no, balance: +f.bal || 0 });
    }
    await refreshAll(session.user.id);
    say(bid ? 'Balance updated' : 'Bank account added');
  };

  const saveTenantSettings = async (patch) => {
    if (!tenant) return;
    await supabase.from('tenants').update(patch).eq('id', tenant.id);
    setTenant((t) => ({ ...t, ...patch }));
    say('Settings saved');
  };

  const attachPeakLink = async (invoiceId, url) => {
    const { error } = await supabase.from('invoices').update({ peak_online_url: url }).eq('id', invoiceId);
    if (error) return say('Error saving link');
    await refreshAll(session.user.id);
    say('Official PEAK invoice link saved');
  };

  const ent = open && ents.find((e) => e.id === open);
  const invHit = useMemo(() => {
    if (!inv) return null;
    for (const e of ents) for (const i of e.items) if (i.ref === inv) return { e, i };
    return null;
  }, [inv, ents]);

  if (!authReady) {
    return <div className="min-h-screen grid place-items-center text-ink2">Loading Banyan Partners…</div>;
  }
  if (!session) {
    return <LoginScreen />;
  }
  
  const NAV = [
    ['dashboard', 'LayoutDashboard', 'Dashboard'],
    ['ledger', 'BookOpenText', 'Ledger'],
    ['calls', 'PhoneCall', 'Follow-ups'],
    ['sources', 'DatabaseZap', 'Data'],
  ];

  return (
    <div className="min-h-full">
      {/* Executive Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top,0px)' }}>
        <div className="max-w-[1240px] mx-auto px-4 md:px-6 h-16 flex items-center gap-3">
          <img
            src="/banyan-logo.png"
            alt="Banyan Partners"
            className="h-10 w-auto shrink-0 object-contain"
          />
          <div className="min-w-0 mr-2">
            <div className="font-serif font-semibold text-[19px] leading-tight text-forest">
              {tenant?.name || 'Banyan Partners'}
            </div>
            <div className="text-[12px] text-ink2 leading-tight">Treasury & AR Collections · THB</div>
          </div>
          <nav className="hidden md:flex items-stretch self-stretch gap-1 ml-4" aria-label="Main">
            {NAV.map(([k, ic, l]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3 inline-flex items-center gap-2 text-[14px] font-semibold border-b-2 -mb-px ${
                  tab === k ? 'border-forest text-forest' : 'border-transparent text-ink2 hover:text-ink'
                }`}
              >
                <Icon n={ic} size={17} />
                {l}
              </button>
            ))}
          </nav>
          <div className="flex-1"></div>
          <button
            onClick={() => setTab('sources')}
            className={`hidden lg:inline-flex items-center gap-1.5 text-[12px] font-semibold px-2.5 min-h-[32px] rounded-full border ${
              st.apiConnected ? 'border-[#CFE3D8] bg-mintt text-mint' : 'border-line bg-inset text-ink2'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${st.apiConnected ? 'bg-mint' : 'bg-gold'}`}></span>
            {st.apiConnected ? 'PEAK API connected' : 'PEAK Excel + DB'}
          </button>
          <Btn icon="FileDown" onClick={() => setModal({ kind: 'download', what: 'all' })} className="hidden md:inline-flex">
            Export
          </Btn>
          <Btn kind="primary" icon="RefreshCw" onClick={syncApi} disabled={syncing} className="!px-3">
            {syncing ? <span>Syncing…</span> : <span className="hidden sm:inline">Sync API</span>}
          </Btn>
          <button
            onClick={() => supabase.auth.signOut()}
            title={`Signed in as ${session.user.email} (Sign out)`}
            className="w-10 h-10 rounded-xl border border-line hover:bg-inset grid place-items-center text-ink2"
          >
            <Icon n="LogOut" size={17} />
          </button>
        </div>
      </header>

      <main className="max-w-[1240px] mx-auto px-4 md:px-6 pt-5 pb-28 md:pb-12">
        {loadingData && entities.length === 0 ? (
          <div className="bg-white border border-line rounded-2xl p-10 text-center text-ink2">
            Loading live database records…
          </div>
        ) : (
          <>
            {tab === 'dashboard' && (
              <Dashboard
                {...{
                  st,
                  ents,
                  cash,
                  totAR,
                  totAP,
                  cur,
                  prev,
                  netCF,
                  flow: computedFlow,
                  go: setTab,
                  setOpen,
                  AR,
                  AP,
                  setModal,
                }}
              />
            )}
            {tab === 'ledger' && <Ledger ents={ents} onOpen={setOpen} setModal={setModal} />}
            {tab === 'calls' && (
              <Calls
                st={st}
                ents={ents}
                logCall={logCall}
                saveContact={saveContact}
                saveTenantSettings={saveTenantSettings}
                setMailCfgLocal={setMailCfgLocal}
                say={say}
                onOpen={setOpen}
                setModal={setModal}
                openInv={setInv}
              />
            )}
            {tab === 'sources' && (
              <Sources
                tenant={tenant}
                user={session.user}
                ents={ents}
                refreshAll={() => refreshAll(session.user.id)}
                saveTenantSettings={saveTenantSettings}
                syncApi={syncApi}
                syncing={syncing}
                say={say}
              />
            )}
          </>
        )}
        <p className="text-[12px] text-ink2 mt-8 pt-4 border-t border-line flex flex-wrap justify-between gap-2">
          <span>Connected to Supabase Cloud (Singapore) · Logged in as {session.user.email}</span>
          <button className="underline text-forest font-medium" onClick={() => refreshAll(session.user.id)}>
            Refresh data
          </button>
        </p>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-line safe-b">
        <div className="grid grid-cols-4">
          {NAV.map(([k, ic, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`relative min-h-[58px] flex flex-col items-center justify-center gap-0.5 text-[12px] font-semibold ${
                tab === k ? 'text-forest' : 'text-faint'
              }`}
            >
              {tab === k && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-b bg-forest"></span>}
              <Icon n={ic} size={21} />
              {l}
            </button>
          ))}
        </div>
      </nav>

      {ent && <EntityView e={ent} st={st} onClose={() => setOpen(null)} setModal={setModal} openInv={setInv} />}
      {inv &&
        (invHit ? (
          <InvoiceDetailModal
            hit={invHit}
            st={st}
            onClose={() => setInv(null)}
            setModal={setModal}
            openCompany={(id) => {
              setInv(null);
              setOpen(id);
            }}
            attachPeakLink={attachPeakLink}
            say={say}
          />
        ) : (
          <Sheet title="Invoice not found" onClose={() => setInv(null)}>
            <p className="text-[14px] text-ink2">{inv} was not found in the database.</p>
          </Sheet>
        ))}

      {modal && (
        <ActionModal
          modal={modal}
          st={st}
          ents={ents}
          onClose={() => setModal(null)}
          addItem={addItem}
          payment={recordPayment}
          logCall={logCall}
          saveContact={saveContact}
          saveBank={saveBank}
          say={say}
        />
      )}

      {toast && (
        <div className="fixed z-[60] left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 bg-forest text-white font-semibold text-[14px] px-4 py-2.5 rounded-xl shadow-paper">
          {toast}
        </div>
      )}
    </div>
  );
}

/* ---------- Tab 1: Dashboard ---------- */
function Dashboard({ st, ents, cash, totAR, totAP, cur, prev, netCF, flow, go, setOpen, AR, AP, setModal }) {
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

/* ---------- Tab 2: Ledger ---------- */
function Ledger({ ents, onOpen, setModal }) {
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

/* ---------- Entity Drill-Down Drawer ---------- */
function EntityView({ e, st, onClose, setModal, openInv }) {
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

/* ---------- Official PEAK Invoice & Tax Invoice Modal ---------- */
function InvoiceDetailModal({ hit, st, onClose, setModal, openCompany, attachPeakLink, say }) {
  const { e, i } = hit;
  const [lk, setLk] = useState(i.peakUrl || '');
  const rec = Math.max(0, i.amount - i.paid);
  const over = overOf(i),
    age = ageOf(i);
  const status = rec <= 0.005 ? 'Paid' : over > 0 ? 'Overdue' : 'Outstanding';
  const sty = { Paid: 'bg-mintt text-mint', Overdue: 'bg-coralt text-coral', Outstanding: 'bg-skyt text-sky' }[status];

  const handleSaveLink = (ev) => {
    ev.preventDefault();
    const u = lk.trim();
    if (!u.startsWith('https://doc.peakaccount.com/')) {
      return say('Please paste a valid https://doc.peakaccount.com/... link');
    }
    attachPeakLink(i.id, u);
  };

  return (
    <div className="fixed inset-0 z-[45] bg-ground overflow-y-auto" role="dialog" aria-label={`Invoice ${i.ref}`}>
      <div className="max-w-[780px] mx-auto px-4 pb-10" style={{ paddingTop: 'calc(env(safe-area-inset-top,0px) + 12px)' }}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="w-11 h-11 rounded-xl bg-inset grid place-items-center" aria-label="Close invoice">
              <Icon n="ArrowLeft" />
            </button>
            <div className="text-muted text-[13px]">Tax Invoice / Document Detail</div>
          </div>
          {i.peakUrl && (
            <a
              href={i.peakUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 rounded-xl bg-forest text-white font-semibold text-[14px] inline-flex items-center gap-2 hover:bg-sage shadow-card"
            >
              <Icon n="ExternalLink" size={17} />
              Open Official PEAK Invoice
            </a>
          )}
        </div>

        {/* Executive Statement Header */}
        <div className="statement rounded-2xl p-5 md:p-6 shadow-paper">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[12px] text-[#C9D6CF] uppercase tracking-wider">Banyan Partners Co., Ltd.</div>
              <div className="font-serif font-semibold text-[30px] leading-tight text-white mt-0.5">{i.ref}</div>
            </div>
            <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${sty}`}>{status}</span>
          </div>

          <button
            onClick={() => openCompany(e.id)}
            className="text-left font-semibold text-[17px] mt-3 underline decoration-[#B8924A] underline-offset-4 text-white"
          >
            {e.name}
          </button>
          <div className="text-[13px] text-[#C9D6CF] mt-1">
            {e.taxId ? `Tax ID: ${e.taxId} (Branch ${e.branch}) · ` : ''}
            {e.contact !== '—' ? e.contact : 'Accounts'} · {e.phone}
          </div>

          <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t rule text-[12px]">
            <div>
              <div className="text-[#C9D6CF]">Grand Total</div>
              <div className="num font-bold text-[18px] text-white">{thb(i.amount)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Paid</div>
              <div className="num font-bold text-[18px] text-[#9FD8BA]">{thb(i.paid)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Receivable Balance</div>
              <div className="num font-bold text-[18px] text-[#F3D9A8]">{thb(rec)}</div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 mt-4 text-[12px]">
            <div>
              <div className="text-[#C9D6CF]">Issue Date</div>
              <div className="num font-semibold text-[14px]">{fmtDY(i.date)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Due Date</div>
              <div className="num font-semibold text-[14px]">{fmtDY(i.due)}</div>
            </div>
            <div>
              <div className="text-[#C9D6CF]">Aging / Overdue</div>
              <div className="num font-semibold text-[14px]">
                {age}d / {rec > 0 ? `${over}d` : '0d'}
              </div>
            </div>
          </div>
        </div>

        {/* Line Items Table (Populated when PEAK API syncs item details) */}
        <Section title="Invoice Line Items & Breakdown" className="mt-4">
          {i.lineItems && i.lineItems.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-muted text-left border-b border-line">
                    <th className="py-2 pr-2 font-medium">#</th>
                    <th className="py-2 pr-2 font-medium">Description</th>
                    <th className="py-2 px-2 font-medium text-right">Qty</th>
                    <th className="py-2 px-2 font-medium text-right">Unit Price</th>
                    <th className="py-2 pl-2 font-medium text-right">Total (THB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {i.lineItems.map((li) => (
                    <tr key={li.id}>
                      <td className="py-2 pr-2 num text-muted">{li.line_no}</td>
                      <td className="py-2 pr-2">{li.description}</td>
                      <td className="py-2 px-2 num text-right">
                        {li.quantity} {li.unit_name || ''}
                      </td>
                      <td className="py-2 px-2 num text-right">{Number(li.unit_price).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                      <td className="py-2 pl-2 num text-right font-semibold">
                        {Number(li.line_total).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bg-inset rounded-xl p-3.5 text-[14px]">
              <div className="text-[12px] text-muted mb-1">Summary Description (from PEAK Report)</div>
              <div className="font-medium text-ink">{i.note || 'Professional Advisory / Accounting Services'}</div>
              <div className="mt-3 pt-2 border-t border-line flex justify-between text-[13px]">
                <span className="text-muted">Grand Total (incl. VAT)</span>
                <span className="num font-bold">{thb(i.amount)}</span>
              </div>
            </div>
          )}
        </Section>

        {/* Attach / View PEAK Online Document Link */}
        <Section title="Official PEAK Online Invoice Link (doc.peakaccount.com)" className="mt-4">
          <form onSubmit={handleSaveLink} className="flex gap-2 flex-col sm:flex-row">
            <input
              value={lk}
              onChange={(ev) => setLk(ev.target.value)}
              placeholder="https://doc.peakaccount.com/invoice?emi=...&eti=..."
              className="flex-1 text-[13px]"
            />
            <Btn kind="primary" type="submit" icon="Link">
              Save Link
            </Btn>
          </form>
          <p className="text-[12px] text-muted mt-2">
            Once PEAK Open API is connected, this link is populated automatically on sync so staff and clients can open the official Thai Tax Invoice in one click.
          </p>
        </Section>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-4">
          {rec > 0 && (
            <Btn kind="primary" icon="BadgeCheck" onClick={() => setModal({ kind: 'pay', eid: e.id, ref: i.ref })}>
              Record Payment
            </Btn>
          )}
          {e.type === 'AR' && (
            <Btn icon="PhoneCall" onClick={() => setModal({ kind: 'call', eid: e.id, ref: i.ref })}>
              Log Follow-up
            </Btn>
          )}
          <Btn icon="FileDown" onClick={() => setModal({ kind: 'download', what: 'invoice', eid: e.id, ref: i.ref })}>
            Download PDF / Excel
          </Btn>
        </div>
      </div>
    </div>
  );
}

/* ---------- Tab 3: Follow-ups CRM & Email Mail-Merge ---------- */
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const ccList = (v) =>
  String(v || '')
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

const MAIL_DEFAULT = {
  from: 'account@banyan.asia',
  cc: '',
  signName: 'Accounts Team',
  signCo: 'Banyan Partners Co., Ltd. | Banyan.asia',
  signContact: 'account@banyan.asia',
  overdueOnly: true,
  tpl: {
    friendly: {
      name: 'Friendly reminder (1–30 days)',
      subject: 'Payment reminder – {{company}} – {{count}} invoice(s) THB {{total}}',
      body: 'Dear {{contact}},\n\nGreetings from Banyan Partners.\n\nThis is a friendly reminder that the following invoice(s) remain outstanding as of {{as_of}}:\n\n{{invoice_table}}\n\nTotal outstanding: THB {{total}}\n\nWe would appreciate it if you could arrange payment at your earliest convenience.\n{{payment_details}}\n\nIf payment has already been made, please send us the transfer slip so we can update our records, and kindly disregard this message.\n\nBest regards,\n\n{{sign_name}}\n{{sign_company}}\n{{sign_contact}}',
    },
    firm: {
      name: 'Second reminder (31–90 days)',
      subject: 'Second reminder: overdue invoices – {{company}} – THB {{total}}',
      body: 'Dear {{contact}},\n\nOur records show that the following invoice(s) are now overdue, the oldest by {{oldest_days}} days:\n\n{{invoice_table}}\n\nTotal outstanding: THB {{total}}\n\nPlease arrange payment within 7 days, or let us know the expected payment date.\n{{payment_details}}\n\nIf there is any question about these invoices, please reply to this email and we will be glad to help.\n\nBest regards,\n\n{{sign_name}}\n{{sign_company}}\n{{sign_contact}}',
    },
    final: {
      name: 'Final notice (90+ days)',
      subject: 'Final notice: outstanding balance THB {{total}} – {{company}}',
      body: 'Dear {{contact}},\n\nDespite our previous reminders, the following invoice(s) remain unpaid, the oldest by {{oldest_days}} days:\n\n{{invoice_table}}\n\nTotal outstanding: THB {{total}}\n\nPlease settle this balance within 7 days of this notice. If we do not receive payment or hear from you, we may need to pause further services until the account is brought up to date.\n{{payment_details}}\n\nIf payment has already been made, please send the transfer slip and disregard this notice.\n\nBest regards,\n\n{{sign_name}}\n{{sign_company}}\n{{sign_contact}}',
    },
  },
};
const levelFor = (e) => (e.maxOver > 90 ? 'final' : e.maxOver > 30 ? 'firm' : 'friendly');
const money2 = (v) => (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function buildEmail(e, cfg, level, footer) {
  const t = cfg.tpl[level];
  const inv = openItems(e)
    .filter((i) => !cfg.overdueOnly || overOf(i) > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const total = inv.reduce((a, i) => a + i.amount - i.paid, 0);
  const table = inv
    .map(
      (i, k) =>
        `${k + 1}. Invoice ${i.ref} | dated ${fmtDY(i.date)} | THB ${money2(i.amount - i.paid)} | ${ageOf(i)} days${
          i.peakUrl ? `\n   View Invoice: ${i.peakUrl}` : ''
        }${i.note ? `\n   ${i.note}` : ''}`
    )
    .join('\n');
  const contact = e.contact && e.contact !== '—' ? e.contact : `${e.name} Accounts Team`;
  const v = {
    company: e.name,
    contact,
    invoice_table: table,
    total: money2(total),
    count: inv.length,
    oldest_days: inv.length ? Math.max(...inv.map(overOf)) : 0,
    as_of: fmtDY(iso(today)),
    payment_details: footer && footer.trim() ? `\nPayment details:\n${footer.trim()}\n` : '',
    sign_name: cfg.signName,
    sign_company: cfg.signCo,
    sign_contact: cfg.signContact,
  };
  const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in v ? String(v[k]) : m));
  const toL = ccList(e.email).filter((x) => EMAIL_RE.test(x));
  const ccL = [...new Set([...ccList(e.cc), ...ccList(cfg.cc)])].filter((x) => EMAIL_RE.test(x) && !toL.includes(x));
  return {
    to: toL.join(', '),
    cc: ccL.join(', '),
    subject: fill(t.subject),
    body: fill(t.body),
    total,
    count: inv.length,
    refs: inv.map((i) => i.ref),
    level,
  };
}

function Calls({ st, ents, logCall, saveContact, saveTenantSettings, setMailCfgLocal, say, onOpen, setModal, openInv }) {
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

/* ---------- Email Reminders & Mail Merge View ---------- */
function EmailView({ st, ents, logCall, saveContact, saveTenantSettings, setMailCfgLocal, say }) {
  const cfg = { ...MAIL_DEFAULT, ...(st.mail || {}), tpl: MAIL_DEFAULT.tpl };
  const [sel, setSel] = useState({});
  const [lvl, setLvl] = useState('auto');
  const [minDays, setMinDays] = useState(1);
  const [prev, setPrev] = useState(null);
  const [q, setQ] = useState('');

  const list = ents
    .filter((e) => e.type === 'AR' && e.total > 0 && e.maxOver >= minDays && (e.name + (e.email || '')).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.maxOver - a.maxOver);

  const lv = (e) => (lvl === 'auto' ? levelFor(e) : lvl);
  const chosen = list.filter((e) => sel[e.id]);
  const ready = chosen.filter((e) => e.email);
  const mails = ready.map((e) => ({ e, ...buildEmail(e, cfg, lv(e), st.footer) }));
  const pv = (prev && ents.find((x) => x.id === prev)) || chosen[0] || list[0];
  const pm = pv && buildEmail(pv, cfg, lv(pv), st.footer);

  const mergeSheet = () => [
    {
      name: 'Mail merge',
      aoa: [
        ['To', 'Cc', 'Subject', 'Body', 'Company', 'Contact', 'Invoices', 'Total_THB', 'Oldest_Days_Overdue', 'Template'],
        ...mails.map((m) => [
          m.to,
          m.cc,
          m.subject,
          m.body,
          m.e.name,
          m.e.contact === '—' ? '' : m.e.contact,
          m.refs.join(', '),
          m.total,
          m.e.maxOver,
          cfg.tpl[m.level].name,
        ]),
      ],
      cols: [30, 22, 50, 80, 36, 22, 40, 14, 12, 24],
      money: [7],
    },
  ];

  const markSent = async () => {
    for (const m of mails) {
      await logCall(m.e.id, {
        outcome: 'Email Reminder Sent',
        next: rel(7),
        note: `${cfg.tpl[m.level].name} emailed to ${m.to} from ${cfg.from}`,
        cref: m.refs.join(', '),
      });
    }
    setSel({});
    say(`Logged ${mails.length} reminder emails`);
  };

  return (
    <div className="space-y-3">
      <Section title="Sender & template" right={<span className="text-[12px] text-muted">From {cfg.from}</span>}>
        <div className="grid sm:grid-cols-2 gap-x-3">
          <Field label="Send from">
            <input
              type="email"
              value={cfg.from}
              onBlur={(e) => saveTenantSettings({ email_from: e.target.value })}
              onChange={(e) => setMailCfgLocal((m) => ({ ...m, from: e.target.value }))}
            />
          </Field>
          <Field label="CC on every email (Banyan team)">
            <input
              value={cfg.cc}
              placeholder="coo@banyan.asia"
              onBlur={(e) => saveTenantSettings({ email_cc: e.target.value })}
              onChange={(e) => setMailCfgLocal((m) => ({ ...m, cc: e.target.value }))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            ['auto', 'Auto by aging'],
            ['friendly', 'Friendly'],
            ['firm', 'Second reminder'],
            ['final', 'Final notice'],
          ].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setLvl(k)}
              className={`min-h-[44px] rounded-xl text-[13px] font-semibold border ${
                lvl === k ? 'border-forest text-forest bg-mintt' : 'border-line text-muted'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title={`Recipients · ${chosen.length} selected`}
        right={
          <div className="flex gap-2">
            <button
              className="text-[13px] text-mint font-semibold"
              onClick={() => {
                const n = {};
                list.forEach((e) => (n[e.id] = true));
                setSel(n);
              }}
            >
              Select all
            </button>
            <button className="text-[13px] text-muted font-semibold" onClick={() => setSel({})}>
              None
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 mb-2">
          <input placeholder="Search company or email" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={minDays} onChange={(e) => setMinDays(+e.target.value)} style={{ width: 'auto' }}>
            {[
              [1, '1+ days'],
              [31, '31+ days'],
              [61, '61+ days'],
              [91, '90+ days'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <ul className="divide-y divide-line max-h-[420px] overflow-y-auto">
          {list.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={!!sel[e.id]}
                onChange={(x) => setSel((s) => ({ ...s, [e.id]: x.target.checked }))}
                style={{ width: 20, height: 20, flex: 'none' }}
              />
              <button className="flex-1 text-left" onClick={() => setPrev(e.id)}>
                <div className="text-[14px] font-medium">{e.name}</div>
                <div className="text-[12px] text-ink2">
                  {e.email || <span className="text-amber">No email</span>} · {cfg.tpl[lv(e)].name.split(' (')[0]}
                </div>
              </button>
              <div className="text-right">
                <div className="num text-[14px] font-semibold">{thbK(e.total)}</div>
                <div className="text-[12px] text-coral">{e.maxOver}d</div>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      {pm && (
        <Section title={`Preview · ${pv.name}`}>
          <div className="bg-white text-ink rounded-lg border border-line shadow-paper p-5 text-[14px] max-w-[720px]">
            <div className="text-[13px] text-ink2 border-b border-line pb-3 mb-3 space-y-0.5">
              <div>
                <b>From:</b> {cfg.from}
              </div>
              <div>
                <b>To:</b> {pm.to || '(no email)'}
              </div>
              {pm.cc && (
                <div>
                  <b>Cc:</b> {pm.cc}
                </div>
              )}
              <div>
                <b>Subject:</b> {pm.subject}
              </div>
            </div>
            <pre className="whitespace-pre-wrap font-sans m-0 text-[14px] leading-relaxed">{pm.body}</pre>
          </div>
        </Section>
      )}

      <Section title={`Batch Export (${ready.length} ready)`}>
        <div className="grid sm:grid-cols-3 gap-2">
          <Btn kind="primary" icon="FileSpreadsheet" disabled={!ready.length} onClick={() => saveXlsx(`Banyan_Reminders_${iso(today)}.xlsx`, mergeSheet(), say)}>
            Mail merge (Excel)
          </Btn>
          <Btn
            icon="FileText"
            disabled={!ready.length}
            onClick={() => {
              triggerBrowserDownload(`Banyan_Reminders_${iso(today)}.csv`, new Blob([sheetsToCsv(mergeSheet())], { type: 'text/csv;charset=utf-8;' }));
              say('CSV downloaded');
            }}
          >
            Mail merge (CSV)
          </Btn>
          <Btn icon="CheckCheck" disabled={!ready.length} onClick={markSent}>
            Mark {ready.length} as sent
          </Btn>
        </div>
      </Section>
    </div>
  );
}

/* ---------- Tab 4: Data Sources & Supabase Upsert ---------- */
function Sources({ tenant, user, ents, refreshAll, saveTenantSettings, syncApi, syncing, say }) {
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

/* ---------- Action Modals ---------- */
function ActionModal({ modal, st, ents, onClose, addItem, payment, logCall, saveContact, saveBank, say }) {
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

function DownloadSheet({ modal, st, ents, onClose, say }) {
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
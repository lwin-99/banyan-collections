import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

/* ---------- helpers ---------- */
export const DAY = 864e5;
export const today = new Date();
today.setHours(0, 0, 0, 0);
export const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const rel = (n) => iso(today.getTime() + n * DAY);
export const daysFrom = (s) => Math.round((new Date(s + 'T00:00:00') - today) / DAY);
export const fmtD = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '–');
export const fmtDY = (s) =>
  s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–';
export const thb = (n) => '฿' + Math.round(n || 0).toLocaleString('en-US');
export const thbK = (n) => {
  const a = Math.abs(n),
    s = n < 0 ? '-' : '';
  return a >= 1e6 ? `${s}฿${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}฿${(a / 1e3).toFixed(0)}K` : `${s}฿${a}`;
};
export const uid = () => Math.random().toString(36).slice(2, 9);
export const fmtSync = (t) =>
  t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';

/* ---------- derived calculations ---------- */
export function calc(e) {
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

export const STATUS_STYLE = {
  Active: 'bg-skyt text-sky',
  Overdue: 'bg-coralt text-coral',
  'Follow-up Needed': 'bg-ambert text-amber',
  Settled: 'bg-mintt text-mint',
};
export const OUTCOMES = ['Called - Promised to Pay', 'No Answer', 'Document Requested', 'Disputed', 'Email Reminder Sent'];
export const OUT_STYLE = {
  'Called - Promised to Pay': 'text-[#8A6A2E]',
  'No Answer': 'text-muted',
  'Document Requested': 'text-sky',
  Disputed: 'text-coral',
  'Email Reminder Sent': 'text-sky',
};

export const ageOf = (i) => Math.max(0, -daysFrom(i.date));
export const overOf = (i) => Math.max(0, -daysFrom(i.due));
export const bucketOf = (d) =>
  d <= 0 ? 'Current' : d <= 30 ? '1–30 days' : d <= 60 ? '31–60 days' : d <= 90 ? '61–90 days' : '90+ days';
export const BUCKETS = ['Current', '1–30 days', '31–60 days', '61–90 days', '90+ days'];
export const openItems = (e) => e.items.filter((i) => i.amount - i.paid > 0.005);
export const lastCallFor = (calls, eid, ref) => calls.find((c) => c.eid === eid && (!ref || !c.ref || c.ref.includes(ref)));
export const dObj = (s) => (s ? new Date(s + 'T00:00:00') : '');
export const safeName = (s) =>
  String(s)
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'file';

/* ---------- Browser File Downloads (.xlsx / .csv / .pdf) ---------- */
export function triggerBrowserDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function saveXlsx(filename, sheets, say) {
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

export function statementSheets(e, calls, allInv, footer) {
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

export function followupRows(ents, calls) {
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

export function followupSheet(rows) {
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

export function allReceivableSheets(ents, calls) {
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

export function sheetsToCsv(sheets, idx) {
  const s = sheets[Math.min(idx || 0, sheets.length - 1)];
  const cell = (v) => {
    if (v instanceof Date) return iso(v);
    if (v == null) return '';
    const t = String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '\uFEFF' + s.aoa.map((r) => r.map(cell).join(',')).join('\r\n');
}

export const pdfSafe = (v) =>
  String(v == null ? '' : v)
    .replace(/[–—]/g, '-')
    .replace(/฿/g, 'THB ')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n]/g, '?');

export function sheetsToPdf(sheets, title) {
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

export function exportAs(fmt, base, sheets, title, say, csvIdx) {
  if (fmt === 'xlsx') return saveXlsx(`${base}.xlsx`, sheets, say);
  if (fmt === 'csv') {
    triggerBrowserDownload(`${base}.csv`, new Blob([sheetsToCsv(sheets, csvIdx)], { type: 'text/csv;charset=utf-8;' }));
    return say('CSV downloaded');
  }
  triggerBrowserDownload(`${base}.pdf`, sheetsToPdf(sheets, title));
  say('PDF downloaded');
}


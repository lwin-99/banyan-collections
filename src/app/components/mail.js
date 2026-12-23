import { fmtDY, ageOf } from '../shared.js';

export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const ccList = (v) =>
  String(v || '')
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export const MAIL_DEFAULT = {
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
export const levelFor = (e) => (e.maxOver > 90 ? 'final' : e.maxOver > 30 ? 'firm' : 'friendly');
export const money2 = (v) => (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function buildEmail(e, cfg, level, footer) {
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

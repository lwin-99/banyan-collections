import { useState } from 'react';
import { today, iso, rel, thbK, triggerBrowserDownload, saveXlsx, sheetsToCsv } from '../shared.js';
import { Btn, Field, Section } from './ui.jsx';
import { MAIL_DEFAULT, levelFor, buildEmail } from './mail.js';

export function EmailView({ st, ents, logCall, saveContact, saveTenantSettings, setMailCfgLocal, say }) {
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

import { useState } from 'react';
import { fmtDY, thb, ageOf, overOf } from '../shared.js';
import { Icon, Btn, Section } from './ui.jsx';

export function InvoiceDetailModal({ hit, st, onClose, setModal, openCompany, attachPeakLink, say }) {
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

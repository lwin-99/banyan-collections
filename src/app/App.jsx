import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { today, iso, rel, thb, calc } from './shared.js';
import { Icon, Btn, Sheet } from './components/ui.jsx';
import { LoginScreen } from './components/login.jsx';
import { Dashboard } from './components/dashboard.jsx';
import { Ledger } from './components/ledger.jsx';
import { EntityView } from './components/entity.jsx';
import { InvoiceDetailModal } from './components/invoice-detail.jsx';
import { Calls } from './components/calls.jsx';
import { Sources } from './components/sources.jsx';
import { ActionModal } from './components/modals.jsx';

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


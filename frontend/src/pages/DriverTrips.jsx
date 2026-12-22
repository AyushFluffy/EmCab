import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, get, patch, put } from '../lib/api';
import { StatusChip } from '../components/BookingBits';
import { SeverityChip } from '../components/CaseCard';
import { useSocketEvent } from '../lib/socket';
import { dt, inr, isPet } from '../lib/format';

const METHOD_LABEL = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash' };

export default function DriverTrips() {
  const [data, setData] = useState(null);
  const [pay, setPay] = useState(null);
  const [err, setErr] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => {
    get('/drivers/me/trips').then(setData).catch((e) => setErr(e.message));
    get('/drivers/me/earnings').then(setPay).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('payout:sent', (p) => {
    setNotice(`EmCab sent you ${inr(p.amount)} for ${p.trips} trip${p.trips > 1 ? 's' : ''}.`);
    load();
  });

  return (
    <div className="page">
      <h1>Your trips</h1>
      {err && <div className="alert alert-error">{err}</div>}
      {notice && <div className="alert alert-ok">💸 {notice}</div>}
      {pay && (
        <div className="card earnings">
          <h2>Your earnings</h2>
          <p className="muted small">You keep {Number(pay.share_pct)}% of every completed trip’s fare; EmCab keeps {100 - Number(pay.share_pct)}%.</p>
          <div className="stats">
            <div className="stat"><span>Completed trips</span><b>{pay.trips}</b></div>
            <div className="stat"><span>Total fares</span><b>{inr(pay.gross)}</b></div>
            <div className="stat"><span>You earned</span><b>{inr(pay.earned)}</b></div>
            <div className="stat"><span>Paid to you</span><b>{inr(pay.paid)}</b></div>
            <div className="stat due"><span>Due to you</span><b>{inr(pay.due)}</b><span>{pay.due_trips} unpaid trip{pay.due_trips === 1 ? '' : 's'}</span></div>
          </div>
          <h3>Where to send your pay</h3>
          <p className="muted small">Add a UPI ID, a bank account, or both. EmCab’s admin sees these when sending your payment.</p>
          <PayoutUpi value={pay.payout_upi} onSaved={(v) => setPay({ ...pay, payout_upi: v })} />
          <BankAccount bank={pay.bank} onSaved={(b) => setPay({ ...pay, bank: b })} />
          {pay.payouts.length > 0 && (
            <>
              <h3>Payments from EmCab</h3>
              <div className="list">
                {pay.payouts.map((p) => (
                  <div key={p.id} className="list-item">
                    <div className="grow">
                      <b>{inr(p.amount)}</b> <span className="muted small">for {p.trips} trip{p.trips > 1 ? 's' : ''} ({inr(p.gross)} fares − {inr(p.commission)} EmCab)</span>
                      <div className="muted small">{dt(p.created_at)} · {METHOD_LABEL[p.method]}{p.paid_to ? ` to ${p.paid_to}` : ''}{p.reference ? ` · ref ${p.reference}` : ''}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {data && data.trips.length === 0 && <div className="empty">No trips yet. Go online from the Drive tab.</div>}
      <div className="list">
        {data?.trips.map((t) => (
          <Link key={t.id} to={`/booking/${t.id}`} className="list-item">
            <div className="grow">
              <b>{t.citizen_name}</b> <span className="muted small">#{t.id} · {t.category_name}</span>
              <div className="muted small">{dt(t.created_at)}{t.distance_km ? ` · ${t.distance_km} km` : ''}</div>
              {t.case_title && <div className="small case-line">{t.case_title} <SeverityChip severity={t.case_severity} /></div>}
            </div>
            <div className="right">
              <StatusChip status={t.status} onSite={t.category_code === 'FIRST_AID_BIKE'} pet={isPet(t.category_code)} />
              <div className="price">{inr(t.final_fare)}</div>
              {t.status === 'completed' && t.final_fare != null && pay && (
                <div className="tiny">
                  {t.payout_id ? <span className="chip chip-completed">Paid</span> : <span className="chip chip-searching">Due {inr((t.final_fare * pay.share_pct) / 100)}</span>}
                </div>
              )}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

const EMPTY_BANK = { account_holder: '', account_number: '', confirm_account_number: '', ifsc: '', bank_name: '' };

/** The bank account salary is paid into. Only the last 4 digits are shown back. */
function BankAccount({ bank, onSaved }) {
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState(EMPTY_BANK);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'ifsc' ? e.target.value.toUpperCase() : e.target.value });

  const open = () => {
    setForm({ ...EMPTY_BANK, account_holder: bank?.holder || '', ifsc: bank?.ifsc || '', bank_name: bank?.bank_name || '' });
    setErr(null);
    setEdit(true);
  };
  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    if (form.account_number.replace(/\s/g, '') !== form.confirm_account_number.replace(/\s/g, '')) return setErr('The two account numbers don’t match');
    setBusy(true);
    try {
      const r = await put('/drivers/me/bank', form);
      onSaved(r.bank);
      setEdit(false);
      setForm(EMPTY_BANK);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm('Remove your bank account from EmCab?')) return;
    setBusy(true);
    try {
      await api('/drivers/me/bank', { method: 'DELETE' });
      onSaved(null);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  if (!edit) {
    return bank ? (
      <div className="bank-saved">
        <span>🏦</span>
        <div className="grow">
          <b>{bank.bank_name || 'Bank account'} •••• {bank.last4}</b>
          <div className="muted small">{bank.holder} · IFSC {bank.ifsc}</div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={open}>Change</button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={remove}>Remove</button>
        {err && <div className="alert alert-error">{err}</div>}
      </div>
    ) : (
      <button className="btn btn-ghost" onClick={open}>🏦 Add bank account</button>
    );
  }
  return (
    <form className="card bank-form" onSubmit={save}>
      <b>{bank ? 'Change bank account' : 'Add bank account'}</b>
      <label>Account holder name <span className="muted small">(as at the bank)</span>
        <input required minLength={3} maxLength={120} value={form.account_holder} onChange={set('account_holder')} autoComplete="name" />
      </label>
      <div className="row2">
        <label>Account number
          <input required inputMode="numeric" pattern="[0-9 ]{9,22}" title="9 to 18 digits" value={form.account_number} onChange={set('account_number')} autoComplete="off" />
        </label>
        <label>Type it again
          <input required inputMode="numeric" value={form.confirm_account_number} onChange={set('confirm_account_number')} autoComplete="off" onPaste={(e) => e.preventDefault()} />
        </label>
      </div>
      <div className="row2">
        <label>IFSC code
          <input required pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" title="Like SBIN0001234" maxLength={11} value={form.ifsc} onChange={set('ifsc')} placeholder="SBIN0001234" autoComplete="off" />
        </label>
        <label>Bank name <span className="muted small">(optional)</span>
          <input maxLength={80} value={form.bank_name} onChange={set('bank_name')} placeholder="State Bank of India" />
        </label>
      </div>
      <p className="muted tiny">Your account number is stored encrypted and is only shown to EmCab’s admin when they send your pay.</p>
      {err && <div className="alert alert-error">{err}</div>}
      <div className="btn-row">
        <button className="btn btn-dark" disabled={busy}>{busy ? 'Saving…' : 'Save bank account'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setEdit(false)}>Cancel</button>
      </div>
    </form>
  );
}

function PayoutUpi({ value, onSaved }) {
  const [edit, setEdit] = useState(!value);
  const [upi, setUpi] = useState(value || '');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!edit) {
    return (
      <p className="small">Payments are sent to <b className="mono">{value}</b>. <button className="link-btn" onClick={() => setEdit(true)}>Change</button></p>
    );
  }
  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await patch('/drivers/me/payout', { payout_upi: upi });
      onSaved(r.payout_upi);
      setEdit(!r.payout_upi);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-form" onSubmit={save}>
      <label className="grow">UPI ID to receive your payments
        <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okbank" autoComplete="off" />
      </label>
      <button className="btn btn-dark" disabled={busy || !upi.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      {err && <div className="alert alert-error">{err}</div>}
    </form>
  );
}

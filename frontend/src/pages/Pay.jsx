import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post } from '../lib/api';
import { useSocketEvent } from '../lib/socket';
import { BRAND_LABEL, cardBrand, groupDigits, luhn, validExpiry } from '../lib/card';
import { dt, inr } from '../lib/format';

const METHODS = [['upi', '📱 UPI'], ['card', '💳 Card'], ['netbanking', '🏦 Netbanking']];

function Receipt({ p, b }) {
  return (
    <div className="card pay-done">
      <div className="goodluck-emoji">{p.status === 'paid' ? '✅' : '⏳'}</div>
      <h2>{p.status === 'paid' ? `Paid ${inr(p.amount)}` : 'Checking your UPI payment'}</h2>
      {p.status === 'verifying' && <p className="muted">We are matching your UPI reference with our account. This page updates by itself when it is confirmed.</p>}
      <div className="kv">
        <div><span>Trip</span><b>#{b.id} · {b.category_name}</b></div>
        <div><span>Method</span><b>{p.method === 'card' ? `${BRAND_LABEL[p.card_brand] || 'Card'} •••• ${p.card_last4}` : p.method === 'upi' ? 'UPI' : p.bank}</b></div>
        <div><span>{p.method === 'upi' ? 'UPI reference' : 'Transaction id'}</span><b className="mono">{p.reference}</b></div>
        <div><span>Date</span><b>{dt(p.verified_at || p.created_at)}</b></div>
      </div>
      {!!p.is_test && <p className="muted tiny">Test payment: no money was charged.</p>}
      <Link className="btn btn-dark btn-block" to={`/booking/${b.id}`}>Back to trip</Link>
    </div>
  );
}

function CardForm({ pay, busy }) {
  const [f, setF] = useState({ number: '', expiry: '', cvv: '', name: '' });
  const [err, setErr] = useState(null);
  const brand = cardBrand(f.number);
  const submit = (e) => {
    e.preventDefault();
    const digits = f.number.replace(/\D/g, '');
    if (!luhn(digits)) return setErr('Check the card number');
    if (!validExpiry(f.expiry)) return setErr('Check the expiry date (MM/YY)');
    if (!new RegExp(`^\\d{${brand === 'amex' ? 4 : 3}}$`).test(f.cvv)) return setErr('Check the CVV');
    setErr(null);
    // Only the brand and last 4 digits are sent. CVV and the full number stay in this browser.
    pay('card', { brand, last4: digits.slice(-4) });
    return undefined;
  };
  const expiry = (v) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  };
  return (
    <form onSubmit={submit}>
      <label>Card number <span className="muted small">{brand !== 'card' && BRAND_LABEL[brand]}</span>
        <input inputMode="numeric" autoComplete="cc-number" value={f.number} onChange={(e) => setF({ ...f, number: groupDigits(e.target.value, brand === 'amex') })} placeholder="1234 5678 9012 3456" required />
      </label>
      <div className="row2">
        <label>Expiry<input inputMode="numeric" autoComplete="cc-exp" value={f.expiry} onChange={(e) => setF({ ...f, expiry: expiry(e.target.value) })} placeholder="MM/YY" required /></label>
        <label>CVV<input inputMode="numeric" autoComplete="cc-csc" type="password" maxLength={4} value={f.cvv} onChange={(e) => setF({ ...f, cvv: e.target.value.replace(/\D/g, '') })} required /></label>
      </div>
      <label>Name on card<input autoComplete="cc-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
      {err && <div className="alert alert-error">{err}</div>}
      <button className="btn btn-red btn-block btn-lg" disabled={busy}>{busy ? 'Processing…' : 'Pay now'}</button>
    </form>
  );
}

function NetbankingForm({ banks, pay, busy }) {
  const [bank, setBank] = useState('');
  const [atBank, setAtBank] = useState(false);
  if (atBank) {
    return (
      <div className="bank-screen">
        <div className="bank-head">🏦 {bank}</div>
        <p>EmCab is asking for a payment from your account.</p>
        <p className="muted small">Test bank page: in live mode you would sign in to your bank here.</p>
        <div className="btn-row">
          <button className="btn btn-red grow" disabled={busy} onClick={() => pay('netbanking', { bank, approved: true })}>{busy ? 'Processing…' : 'Approve payment'}</button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => pay('netbanking', { bank, approved: false }).finally(() => setAtBank(false))}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label>Your bank
        <select value={bank} onChange={(e) => setBank(e.target.value)}>
          <option value="">Choose your bank</option>
          {banks.map((x) => <option key={x}>{x}</option>)}
        </select>
      </label>
      <button className="btn btn-red btn-block btn-lg" disabled={!bank} onClick={() => setAtBank(true)}>Continue to bank</button>
    </div>
  );
}

function UpiForm({ upi, amount, invoice, pay, busy }) {
  const [utr, setUtr] = useState('');
  const link = upi.upi_id
    ? `upi://pay?pa=${encodeURIComponent(upi.upi_id)}&pn=${encodeURIComponent(upi.payee)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`EmCab ${invoice}`)}`
    : null;
  return (
    <div className="upi">
      <ol className="small">
        <li>Scan this QR with any UPI app (Google Pay, PhonePe, Paytm, BHIM…) and pay <b>{inr(amount)}</b>.</li>
        <li>Copy the 12-digit UPI reference (UTR) from the payment receipt in your app.</li>
        <li>Enter it below. We confirm it with our account, usually within minutes.</li>
      </ol>
      <img className="upi-qr" src="/upi-qr.jpg" alt="EmCab UPI QR code" />
      {upi.upi_id && <div className="center small">UPI ID: <b className="mono">{upi.upi_id}</b></div>}
      {link && <a className="btn btn-dark btn-block upi-app" href={link}>Open UPI app on this phone</a>}
      <form onSubmit={(e) => { e.preventDefault(); pay('upi', { utr }); }}>
        <label>UPI reference number (UTR)
          <input inputMode="numeric" value={utr} onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="12 digits" required />
        </label>
        <button className="btn btn-red btn-block btn-lg" disabled={busy || utr.length !== 12}>{busy ? 'Sending…' : 'I have paid'}</button>
      </form>
    </div>
  );
}

export default function Pay() {
  const { id } = useParams();
  const [b, setB] = useState(null);
  const [opts, setOpts] = useState(null);
  const [method, setMethod] = useState('upi');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = useCallback(() => get(`/bookings/${id}`).then((d) => setB(d.booking)).catch((e) => setErr(e.message)), [id]);
  useEffect(() => {
    load();
    get('/payments/options').then(setOpts).catch((e) => setErr(e.message));
  }, [load]);
  useSocketEvent('payment:updated', (p) => Number(p.booking_id) === Number(id) && load());

  const pay = async (m, body) => {
    setBusy(true);
    setErr(null);
    try {
      await post(`/payments/${m}`, { booking_id: Number(id), ...body });
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
      await load();
    }
  };

  if (!b || !opts) return <div className="page">{err ? <div className="alert alert-error">{err}</div> : <div className="spinner" />}</div>;
  const amount = b.invoice?.total;
  const done = ['paid', 'verifying'].includes(b.payment_status);
  const rejected = b.payment?.status === 'rejected';
  return (
    <div className="page narrow">
      <Link to={`/booking/${b.id}`} className="small">← Trip #{b.id}</Link>
      <h1>Pay for your trip</h1>
      {done ? <Receipt p={b.payment} b={b} /> : b.payment_status !== 'due' ? (
        <div className="empty">You can pay once the trip is completed.</div>
      ) : (
        <div className="card">
          <div className="pay-amount"><span className="muted">{b.category_name} · {b.invoice.invoice_number}</span><b>{inr(amount)}</b></div>
          {rejected && <div className="alert alert-error">We could not find your last UPI payment (ref {b.payment.reference}). Check the number or pay again.</div>}
          <div className="tabs pay-tabs">
            {METHODS.map(([k, label]) => <button key={k} className={method === k ? 'on' : ''} onClick={() => { setMethod(k); setErr(null); }}>{label}</button>)}
          </div>
          {opts.test_mode && method !== 'upi' && (
            <div className="hint">🧪 Test mode: no money is charged. Use card <b className="mono">4111 1111 1111 1111</b>, any future expiry and any CVV. Card <b className="mono">4000 0000 0000 0002</b> is declined, to try a failed payment.</div>
          )}
          {!opts.test_mode && method !== 'upi' && <div className="alert alert-error">{method === 'card' ? 'Card' : 'Netbanking'} payments are not set up yet. Please pay by UPI.</div>}
          {err && <div className="alert alert-error">{err}</div>}
          {method === 'card' && opts.test_mode && <CardForm pay={pay} busy={busy} />}
          {method === 'netbanking' && opts.test_mode && <NetbankingForm banks={opts.banks} pay={pay} busy={busy} />}
          {method === 'upi' && <UpiForm upi={opts.upi} amount={amount} invoice={b.invoice.invoice_number} pay={pay} busy={busy} />}
          <p className="muted tiny center">🔒 EmCab never stores your card number or CVV.</p>
        </div>
      )}
    </div>
  );
}

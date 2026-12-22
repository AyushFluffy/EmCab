import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { isPet } from '../lib/format';
import Vehicle from './Vehicle';

const QUICK = ['Not breathing', 'Heavy bleeding', 'Chest pain', 'Choking', 'Burn', 'Broken bone', 'Seizure'];
const SERVICE = { FIRST_AID_BIKE: 'First-Aid Bike', MINI_VAN: 'Mini Van Ambulance', MID_SIZE: 'Mid-Size Ambulance', FULL_SCALE: 'Full-Scale Ambulance', PET_AMBULANCE: 'Pet Ambulance' };
const LEVEL = { emergency: 'Emergency', soon: 'Needs medical care', minor: 'Minor' };

// What the assistant said, as plain text, so the next question keeps its context.
const asText = (m) => (m.role === 'user' ? m.text : [m.text, ...(m.steps || []).map((s, i) => `${i + 1}. ${s}`)].join('\n').slice(0, 1000));

export default function FirstAidChat({ messages, setMessages, onSos, onClose }) {
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const end = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy, err]);
  useEffect(() => input.current?.focus(), []);

  const send = async (value) => {
    const said = value.trim();
    if (!said || busy) return;
    const next = [...messages, { role: 'user', text: said }];
    setMessages(next);
    setText('');
    setErr(null);
    setBusy(true);
    try {
      const a = await post('/assistant', { messages: next.map((m) => ({ role: m.role, text: asText(m) })) });
      setMessages([...next, { role: 'assistant', text: a.reply, steps: a.steps, level: a.level, service: a.service, source: a.source }]);
    } catch (e) {
      setMessages(messages); // put the question back in the box so it can be sent again
      setText(said);
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const book = (code) => {
    onClose();
    nav('/book', { state: { service: code, pets: isPet(code), notes: messages.filter((m) => m.role === 'user').map((m) => m.text).join('. ').slice(0, 500) } });
  };

  return (
    <section className="chat" aria-label="First-aid chat">
      <header className="chat-head">
        <div className="grow">
          <b>First-aid help</b>
          <div className="tiny">AI guidance, not a doctor</div>
        </div>
        <a className="btn btn-sm btn-red" href="tel:108">Call 108</a>
        <button className="chat-close" aria-label="Close chat" onClick={onClose}>×</button>
      </header>

      <div className="chat-body" aria-live="polite">
        <div className="msg msg-bot">
          <p>What happened? I will give you steps to follow until help arrives.</p>
          <p className="muted tiny">If someone's life is in danger, tap SOS first. Do not type names or ID numbers: messages may be sent to Anthropic, the AI provider.</p>
        </div>
        {messages.length === 0 && (
          <div className="quick">{QUICK.map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}</div>
        )}
        {messages.map((m, i) => (m.role === 'user' ? (
          <div key={i} className="msg msg-me">{m.text}</div>
        ) : (
          <div key={i} className={`msg msg-bot level-${m.level}`}>
            {LEVEL[m.level] && <span className={`chip lvl-${m.level}`}>{LEVEL[m.level]}</span>}
            <p>{m.text}</p>
            {m.steps?.length > 0 && <ol>{m.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
            {m.level === 'emergency' && m.service && <button className="btn btn-red btn-block" onClick={onSos}>🆘 Send an ambulance now</button>}
            {m.level !== 'emergency' && m.service && (
              <button className="btn btn-dark btn-block btn-sm" onClick={() => book(m.service)}><Vehicle code={m.service} scale={0.42} /> Book {SERVICE[m.service]}</button>
            )}
            {m.source === 'guide' && <p className="muted tiny">From the built-in first-aid guide</p>}
          </div>
        )))}
        {busy && <div className="msg msg-bot"><span className="spinner sm" /> Thinking…</div>}
        {err && <div className="alert alert-error">{err}</div>}
        <div ref={end} />
      </div>

      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input ref={input} aria-label="Describe what happened" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. My father has chest pain" maxLength={1000} />
        <button className="btn btn-dark" disabled={busy || !text.trim()}>Send</button>
      </form>
    </section>
  );
}

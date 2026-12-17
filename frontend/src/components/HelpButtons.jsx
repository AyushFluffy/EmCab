import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import FirstAidChat from './FirstAidChat';
import Sos from './Sos';

/** Floating SOS and first-aid chat, on every page for people in citizen mode. */
export default function HelpButtons() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [chat, setChat] = useState(false);
  const [sos, setSos] = useState(false);
  const [sosNotes, setSosNotes] = useState(null);
  const [messages, setMessages] = useState([]);

  // A new person on this device must not see the previous person's chat or pin.
  useEffect(() => {
    setMessages([]);
    setChat(false);
    setSos(false);
    const id = user?.id;
    return () => {
      if (id) sessionStorage.removeItem('emcab_last_pickup');
    };
  }, [user?.id]);

  const closeSos = useCallback(() => setSos(false), []);
  if (!user || user.active_role !== 'citizen' || pathname.startsWith('/admin')) return null;

  const openSos = (notes) => {
    setSosNotes(notes || null);
    setChat(false);
    setSos(true);
  };
  const said = () => messages.filter((m) => m.role === 'user').map((m) => m.text).join('. ').slice(0, 500);

  return (
    <>
      {!chat && !sos && (
        <div className="help-fab">
          <button className="fab-sos" onClick={() => openSos()} aria-label="SOS: send an ambulance now">SOS</button>
          <button className="fab-chat" onClick={() => setChat(true)} aria-label="First-aid help">💬<span>&nbsp;First-aid help</span></button>
        </div>
      )}
      {chat && <FirstAidChat messages={messages} setMessages={setMessages} onSos={() => openSos(said())} onClose={() => setChat(false)} />}
      {sos && <Sos notes={sosNotes} onClose={closeSos} />}
    </>
  );
}

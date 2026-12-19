// Trợ lý "Tiểu Yêu Tinh" ở góc phải dưới: chat, hỏi đáp, tổng kết số liệu.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { answer, buildContext, ASSISTANT_NAME, QUICK_ASKS, type AssistantLink } from '../domain/assistant';

interface Msg { id: string; role: 'user' | 'bot'; text: string; links?: AssistantLink[]; source?: 'local' | 'ai' | 'fallback'; at: string }
const STORE_KEY = 'qnt-assistant-chat';
const MAX_KEEP = 50;

function loadMsgs(): Msg[] {
  try { const v = JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); return Array.isArray(v) ? v.slice(-MAX_KEEP) : []; } catch { return []; }
}

/** Hình đại diện tiên nhỏ (vẽ riêng, không dùng ảnh ngoài). */
export function FairyAvatar({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="fairy-svg">
      <circle cx="32" cy="32" r="31" fill="#0d4a30" />
      <ellipse cx="17" cy="33" rx="11" ry="15" fill="#c7ead6" opacity=".85" transform="rotate(-24 17 33)" />
      <ellipse cx="47" cy="33" rx="11" ry="15" fill="#c7ead6" opacity=".85" transform="rotate(24 47 33)" />
      <ellipse cx="19" cy="44" rx="6" ry="8" fill="#8fd3ad" opacity=".8" transform="rotate(-35 19 44)" />
      <ellipse cx="45" cy="44" rx="6" ry="8" fill="#8fd3ad" opacity=".8" transform="rotate(35 45 44)" />
      <path d="M24 58 L32 36 L40 58 Z" fill="#2a9566" />
      <path d="M24 58 Q32 61 40 58" stroke="#e9b949" strokeWidth="2" fill="none" />
      <circle cx="32" cy="27" r="10" fill="#fde3c8" />
      <path d="M21.5 27 Q22 15 32 15 Q42 15 42.5 27 Q40 20 32 20 Q25 20 21.5 27 Z" fill="#3b2a1a" />
      <circle cx="28.3" cy="28" r="1.4" fill="#16241d" />
      <circle cx="35.7" cy="28" r="1.4" fill="#16241d" />
      <path d="M29 32 Q32 34.5 35 32" stroke="#c0352b" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <circle cx="26" cy="31" r="1.6" fill="#f6a5a5" opacity=".7" />
      <circle cx="38" cy="31" r="1.6" fill="#f6a5a5" opacity=".7" />
      <path d="M32 9 l1.6 3.4 3.7.5-2.7 2.6.7 3.7-3.3-1.8-3.3 1.8.7-3.7-2.7-2.6 3.7-.5z" fill="#e9b949" />
      <line x1="44" y1="44" x2="52" y2="20" stroke="#e9b949" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M52 14 l1.3 2.7 3 .4-2.2 2.1.5 3-2.6-1.4-2.6 1.4.5-3-2.2-2.1 3-.4z" fill="#f6e2ad" />
    </svg>
  );
}

/** Hiển thị **đậm** và xuống dòng; không chèn HTML thô. */
function RichLine({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return <>{parts.map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;
}

export function Assistant() {
  const { db, now } = useStore();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(loadMsgs);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<{ on: boolean; model: string | null }>({ on: false, model: null });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/assistant/status', { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j && typeof j.ai === 'boolean') setAi({ on: j.ai, model: j.model ?? null }); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(msgs.slice(-MAX_KEEP))); } catch { /* bộ nhớ đầy */ } }, [msgs]);
  useEffect(() => { if (open) { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); inputRef.current?.focus(); } }, [open, msgs, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const push = (m: Omit<Msg, 'id' | 'at'>) => setMsgs((xs) => [...xs, { ...m, id: Math.random().toString(36).slice(2), at: new Date().toISOString() }].slice(-MAX_KEEP));

  async function ask(q: string) {
    const question = q.trim().slice(0, 2000);
    if (!question || busy) return;
    setInput('');
    const history = msgs.slice(-10).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
    push({ role: 'user', text: question });
    setBusy(true);
    const local = answer(db, now, question);
    try {
      if (ai.on) {
        try {
          const r = await fetch('/api/v1/assistant', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ question, context: buildContext(db, now), history }),
          });
          const j = await r.json().catch(() => null);
          if (r.ok && j && typeof j.answer === 'string') { push({ role: 'bot', text: j.answer, links: local.links, source: 'ai' }); return; }
        } catch { /* rơi về chế độ ngoại tuyến */ }
        push({ role: 'bot', text: local.text, links: local.links, source: 'fallback' });
        return;
      }
      await new Promise((res) => setTimeout(res, 250));
      push({ role: 'bot', text: local.text, links: local.links, source: 'local' });
    } finally { setBusy(false); }
  }

  const welcome = answer(db, now, 'xin chào');

  return (
    <>
      {!open && (
        <button className="fairy-fab" onClick={() => setOpen(true)} aria-label={`Mở trợ lý ${ASSISTANT_NAME}`} title={`Hỏi ${ASSISTANT_NAME}`}>
          <FairyAvatar size={52} />
          <span className="fairy-fab-label hide-sm">Hỏi {ASSISTANT_NAME}</span>
        </button>
      )}
      {open && (
        <section className="fairy-panel" role="dialog" aria-label={`Trợ lý ${ASSISTANT_NAME}`}>
          <header className="fairy-head">
            <FairyAvatar size={40} />
            <div className="grow">
              <strong>{ASSISTANT_NAME}</strong>
              <div className="fairy-mode">{ai.on ? <>● AI Claude đang bật</> : <>● Ngoại tuyến · trả lời từ dữ liệu trong máy</>}</div>
            </div>
            {msgs.length > 0 && <button className="fairy-icon" onClick={() => setMsgs([])} title="Xóa hội thoại" aria-label="Xóa hội thoại">⟲</button>}
            <button className="fairy-icon" onClick={() => setOpen(false)} title="Đóng (Esc)" aria-label="Đóng trợ lý">✕</button>
          </header>
          <div className="fairy-list" ref={listRef} aria-live="polite">
            <div className="fairy-msg bot">
              <div className="fairy-bubble">{welcome.text.split('\n').map((l, i) => <div key={i}><RichLine text={l} /></div>)}</div>
            </div>
            {msgs.map((m) => (
              <div key={m.id} className={`fairy-msg ${m.role}`}>
                <div className="fairy-bubble">
                  {m.text.split('\n').map((l, i) => <div key={i}>{l ? <RichLine text={l} /> : <br />}</div>)}
                  {m.links && m.links.length > 0 && (
                    <div className="fairy-links">
                      {m.links.map((k) => <button key={k.to + k.label} onClick={() => { nav(k.to); if (window.innerWidth < 720) setOpen(false); }}>{k.label} →</button>)}
                    </div>
                  )}
                  {m.role === 'bot' && m.source === 'fallback' && <div className="fairy-note">AI tạm không phản hồi, em trả lời bằng dữ liệu trong máy.</div>}
                  {m.role === 'bot' && m.source === 'ai' && <div className="fairy-note">Trả lời bởi AI dựa trên số liệu phần mềm — anh/chị kiểm tra lại trước khi dùng.</div>}
                </div>
              </div>
            ))}
            {busy && <div className="fairy-msg bot"><div className="fairy-bubble fairy-typing" aria-label="Đang trả lời"><span /><span /><span /></div></div>}
          </div>
          <div className="fairy-chips">
            {QUICK_ASKS.map((q) => <button key={q} onClick={() => ask(q)} disabled={busy}>{q}</button>)}
          </div>
          <form className="fairy-input" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <textarea
              ref={inputRef} rows={1} value={input} maxLength={2000}
              placeholder="Hỏi em: tổng kết hôm nay, QNT-001, khách nóng…"
              aria-label="Nội dung câu hỏi"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }}
            />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Gửi">➤</button>
          </form>
        </section>
      )}
    </>
  );
}

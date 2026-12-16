import React, { useEffect, useRef, useState } from 'react';
import { Send, MessageSquare, X } from 'lucide-react';
import type { ChatMessage } from '../types';

interface StudioChatPanelProps {
  messages: ChatMessage[];
  role: 'producer' | 'director';
  connected: boolean;
  onSendMessage: (text: string) => void;
  onClose?: () => void;
  compact?: boolean;
}

const QUICK_CUES = [
  'Please switch to Camera 1',
  'Camera 2 is not working',
  'Audio is too low',
  'Ready for the next transition',
];

export const StudioChatPanel: React.FC<StudioChatPanelProps> = ({
  messages,
  role,
  connected,
  onSendMessage,
  onClose,
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSendMessage(text);
    setDraft('');
  };

  return (
    <div className="flex h-full flex-col bg-[#121419] border border-[#262B35] rounded-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#22262E] bg-[#161920] px-3 py-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-3.5 w-3.5 text-blue-400" />
          <span className="text-xs font-semibold text-[#F1F5F9]">
            Producer ↔ Director Chat
          </span>
          <span
            className={`text-[10px] font-mono ${
              connected ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {connected ? 'LIVE' : 'OFFLINE'}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#94A3B8] hover:bg-[#22262E] hover:text-white cursor-pointer"
            aria-label="Close chat"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className={`flex-1 overflow-y-auto p-3 space-y-2.5 ${compact ? 'max-h-[260px]' : ''}`}>
        {messages.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#64748B]">
            No messages yet. Send a live production cue below.
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderRole === role;
            const timeStr = new Date(msg.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 text-[10px] text-[#64748B]">
                  <span
                    className={`font-semibold uppercase ${
                      msg.senderRole === 'director' ? 'text-red-400' : 'text-blue-400'
                    }`}
                  >
                    {msg.senderRole}
                  </span>
                  <span>·</span>
                  <span className="font-mono">{timeStr}</span>
                </div>
                <div
                  className={`mt-1 max-w-[85%] rounded px-2.5 py-1.5 text-xs ${
                    isMine
                      ? 'bg-blue-600/25 border border-blue-500/40 text-[#F1F5F9]'
                      : 'bg-[#1B1F27] border border-[#2C313C] text-[#E2E8F0]'
                  }`}
                >
                  {msg.message}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-[#22262E] bg-[#14171D] p-2">
        <div className="mb-2 flex flex-wrap gap-1">
          {QUICK_CUES.map((cue) => (
            <button
              key={cue}
              type="button"
              onClick={() => onSendMessage(cue)}
              className="rounded border border-[#282D37] bg-[#1B1F27] px-2 py-1 text-[10px] text-[#CBD5E1] hover:border-blue-500 hover:text-white cursor-pointer"
            >
              {cue}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message as ${role}...`}
            className="flex-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!connected || !draft.trim()}
            className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3 w-3" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};

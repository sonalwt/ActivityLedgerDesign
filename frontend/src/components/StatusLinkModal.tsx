import React, { useState } from 'react';
import { X, Link as LinkIcon, CheckCircle2, Loader2 } from 'lucide-react';
import { TaskStatus } from '../types';

interface StatusLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (link: string) => void;
  status: TaskStatus;
}

export default function StatusLinkModal({ isOpen, onClose, onConfirm, status }: StatusLinkModalProps) {
  const [link, setLink] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleDone = () => {
    if (!link.trim()) return;
    setLoading(true);
    onConfirm(link.trim());
    setLoading(false);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-300">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-lg shadow-amber-500/10">
              <LinkIcon size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">Provide File Link</h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Required for "{status}"</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors">
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Working File Link (Open File)
            </label>
            <input
              type="url"
              placeholder="Paste your working file link here..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-xl px-4 py-3 text-sm transition-all dark:text-white"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleDone();
              }}
            />
          </div>
          <div className="p-3 bg-indigo-50 dark:bg-indigo-900/10 rounded-xl border border-indigo-100 dark:border-indigo-900/20">
            <p className="text-[10px] text-indigo-600 dark:text-indigo-400 italic text-center font-medium">
              This link is required so any collaborator can pick up where you left off.
            </p>
          </div>
        </div>

        <div className="p-6 bg-slate-50 dark:bg-slate-800/50 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 text-sm font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl transition-colors"
          >
            Cancel
          </button>
          <button
            disabled={!link.trim() || loading}
            onClick={handleDone}
            className="flex-[2] py-3 bg-indigo-600 text-white text-sm font-bold rounded-2xl hover:bg-indigo-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20"
          >
            {loading ? <Loader2 className="animate-spin" size={18} /> : <CheckCircle2 size={18} />}
            Confirm & Save
          </button>
        </div>
      </div>
    </div>
  );
}

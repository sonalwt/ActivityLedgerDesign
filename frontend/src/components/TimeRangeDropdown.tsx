import React, { useState } from 'react';
import { Calendar as CalendarIcon, ChevronDown } from 'lucide-react';
import { TimeRange } from '../types';
import { cn } from '../lib/utils';

interface TimeRangeDropdownProps {
  value: TimeRange;
  onChange: (v: TimeRange) => void;
}

export default function TimeRangeDropdown({ value, onChange }: TimeRangeDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const ranges: TimeRange[] = ['Day', 'Week', 'Month', 'Year', 'Custom'];

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
      >
        {value === 'Custom' ? <CalendarIcon size={14} className="text-indigo-600" /> : value}
        <ChevronDown size={14} className={cn("transition-transform text-slate-400", isOpen && "rotate-180")} />
      </button>
      {isOpen && (
        <div className="absolute right-0 mt-2 w-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95">
          {ranges.map(r => (
            <button
              key={r}
              onClick={() => {
                onChange(r);
                setIsOpen(false);
              }}
              className={cn(
                "w-full text-left px-4 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between",
                value === r ? "text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50/50 dark:bg-indigo-900/20" : "text-slate-600 dark:text-slate-400"
              )}
            >
              <div className="flex items-center gap-2">
                {r === 'Custom' && <CalendarIcon size={14} />}
                {r}
              </div>
              {value === r && <div className="w-1.5 h-1.5 rounded-full bg-indigo-600" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

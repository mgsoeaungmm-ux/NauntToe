import {
  Captions,
  Download,
  FileText,
  Mic,
  Play,
  Sparkles,
} from 'lucide-react';
import type {ScreenId} from '../types/recap';

interface StudioStepBarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
}

const STUDIO_STEPS: Array<{
  id: ScreenId;
  label: string;
  icon: typeof Sparkles;
}> = [
  {id: 'analysis', label: 'စိစစ်မှု', icon: Sparkles},
  {id: 'script', label: 'စာသား', icon: FileText},
  {id: 'voiceover', label: 'အသံ', icon: Mic},
  {id: 'subtitles', label: 'စာတန်း', icon: Captions},
  {id: 'preview', label: 'အကြိုကြည့်', icon: Play},
  {id: 'export', label: 'ထုတ်ယူ', icon: Download},
];

export function StudioStepBar({activeScreen, onNavigate}: StudioStepBarProps) {
  return (
    <div
      role="tablist"
      aria-label="စတူဒီယို လုပ်ငန်းစဉ် အဆင့်များ"
      className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
    >
      {STUDIO_STEPS.map((step) => {
        const Icon = step.icon;
        const active = activeScreen === step.id;
        return (
          <button
            key={step.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onNavigate(step.id)}
            className={`min-h-[42px] px-3.5 rounded-xl text-xs md:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
              active
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-sky-800 hover:border-sky-200'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{step.label}</span>
          </button>
        );
      })}
    </div>
  );
}

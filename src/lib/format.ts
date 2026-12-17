import type {
  ProjectStatus,
  StudioSettings,
  SubtitleFontSize,
  SubtitleOutline,
  SubtitlePosition,
} from '../types/recap';

export function isProjectActiveProcessing(status: ProjectStatus | undefined): boolean {
  return (
    status === 'queued' ||
    status === 'extracting_audio' ||
    status === 'transcribing' ||
    status === 'understanding' ||
    status === 'scripting' ||
    status === 'synthesizing' ||
    status === 'subtitling' ||
    status === 'rendering'
  );
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '00:00';
  }
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimestampPrecise(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00.00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(2).padStart(5, '0')}`;
}

export function formatRelativeDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return 'ယခုလေးတင်';
  }
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} · ${hours}:${minutes}`;
}

export function getStatusLabel(status: ProjectStatus): string {
  switch (status) {
    case 'uploaded':
      return 'တင်ပြီး (အဆင်သင့်)';
    case 'queued':
      return 'တန်းစီနေသည်';
    case 'extracting_audio':
      return 'အသံဖိုင် ခွဲထုတ်နေသည်';
    case 'transcribing':
      return 'စာသားပြောင်းနေသည်';
    case 'understanding':
      return 'ဇာတ်လမ်း စိစစ်နေသည်';
    case 'scripting':
      return 'မြန်မာစာသား ရေးနေသည်';
    case 'synthesizing':
      return 'အသံသွင်းနေသည်';
    case 'subtitling':
      return 'စာတန်းထိုး ဖန်တီးနေသည်';
    case 'ready_for_render':
      return 'Part 2 ပြီးဆုံး (Render အသင့်)';
    case 'rendering':
      return 'MP4 Render လုပ်နေသည်';
    case 'completed':
      return 'ပြီးဆုံးပါပြီ';
    case 'blocked':
      return 'ရပ်တန့်နေသည်';
    case 'error':
      return 'အမှားအယွင်း';
    default:
      return 'မူကြမ်း';
  }
}

export function getSubtitleFontSizeLabel(size: SubtitleFontSize): string {
  switch (size) {
    case 'small':
      return 'အသေး';
    case 'large':
      return 'အကြီး';
    default:
      return 'အလတ်';
  }
}

export function getSubtitleOutlineLabel(outline?: SubtitleOutline): string {
  switch (outline) {
    case 'thin':
      return 'ပါး';
    case 'thick':
      return 'ထူ';
    default:
      return 'အလတ်';
  }
}

export function getSubtitlePositionLabel(pos?: SubtitlePosition): string {
  switch (pos) {
    case 'top':
      return 'အပေါ်';
    case 'middle':
      return 'အလယ်';
    default:
      return 'အောက်';
  }
}

const STAGE_LABEL_MY: Record<string, string> = {
  upload: 'ဗီဒီယို တင်ခြင်း',
  extract_audio: 'အသံဖိုင် ခွဲထုတ်ခြင်း',
  transcribe: 'စကားပြော စာသားပြောင်းခြင်း',
  understand_story: 'ဇာတ်လမ်း စိစစ်ခြင်း',
  generate_recap: 'မြန်မာစာသား ဖန်တီးခြင်း',
  generate_voiceover: 'Nara Mini V1 အသံသွင်းခြင်း',
  create_subtitles: 'စာတန်းထိုး ဖန်တီးခြင်း',
  prepare_video: 'ဗီဒီယို ပြင်ဆင်ခြင်း',
  sync_voiceover: 'အသံဖိုင် ချိန်ကိုက်ခြင်း',
  render_subtitles: 'စာတန်းထိုး ထည့်သွင်းခြင်း',
  encode_mp4: 'MP4 ဗီဒီယို ဖန်တီးခြင်း',
  validate_mp4: 'နောက်ဆုံးဗီဒီယို စစ်ဆေးခြင်း',
};

export function getPipelineStageLabel(stageId: string, fallbackLabel: string): string {
  return STAGE_LABEL_MY[stageId] ?? fallbackLabel;
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  language: 'my',
  ttsEngine: 'nara-mini-v1',
  voiceId: 'shoon',
  speechSpeed: 1.0,
  subtitlesEnabled: true,
  subtitleFontSize: 'medium',
  subtitleColor: '#FFFFFF',
  subtitleOutline: 'medium',
  subtitlePosition: 'bottom',
};

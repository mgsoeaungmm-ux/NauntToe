import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSubtitleMetrics,
  wrapMyanmarSubtitleLinesShared,
} from '../../shared/subtitleLayout.ts';
import type {
  RecapSegment,
  SubtitleColor,
  SubtitleCueItem,
  SubtitleFontSize,
  SubtitleOutline,
  SubtitlePosition,
} from '../types.ts';

export const NOTO_MYANMAR_FONT_NAME = 'Noto Sans Myanmar';
export const NOTO_MYANMAR_FONT_DIR = path.resolve(process.cwd(), 'public', 'fonts');
export const NOTO_MYANMAR_FONT_PATH = path.join(
  NOTO_MYANMAR_FONT_DIR,
  'NotoSansMyanmar-Regular.ttf',
);

export function assertNotoMyanmarFontAvailable(): string {
  if (!fs.existsSync(NOTO_MYANMAR_FONT_PATH)) {
    throw new Error(
      `Noto Sans Myanmar font file is missing at ${NOTO_MYANMAR_FONT_PATH}.`,
    );
  }
  const stat = fs.statSync(NOTO_MYANMAR_FONT_PATH);
  if (stat.size < 10000) {
    throw new Error('NotoSansMyanmar-Regular.ttf font file appears invalid or corrupted.');
  }
  return NOTO_MYANMAR_FONT_PATH;
}

export const ALLOWED_SUBTITLE_COLORS: SubtitleColor[] = [
  '#FFFFFF',
  '#FACC15',
  '#67E8F9',
];

function formatSrtTime(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const normalizedMs = ms >= 1000 ? 999 : ms;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds,
  ).padStart(2, '0')},${String(normalizedMs).padStart(3, '0')}`;
}

function formatAssTime(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const cs = Math.round((safe - Math.floor(safe)) * 100);
  const normalizedCs = cs >= 100 ? 99 : cs;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
    2,
    '0',
  )}.${String(normalizedCs).padStart(2, '0')}`;
}

function hexToAssColor(hexColor: SubtitleColor, alphaHex = '00'): string {
  const hex = hexColor.replace('#', '');
  const r = hex.slice(0, 2);
  const g = hex.slice(2, 4);
  const b = hex.slice(4, 6);
  return `&H${alphaHex}${b}${g}${r}`;
}

export function wrapMyanmarSubtitleLines(
  text: string,
  maxGraphemesPerLine = 26,
  maxLines = 4,
): string {
  return wrapMyanmarSubtitleLinesShared(text, maxGraphemesPerLine, maxLines);
}

/**
 * Generates Myanmar Unicode subtitle cues synced with measured voiceover timings.
 * Splits long passages into readable multi-line chunks without breaking Myanmar words/clusters
 * and without performing any Zawgyi conversion.
 */
export function generateSubtitleCuesFromSegments(
  segments: RecapSegment[],
  maxGraphemesPerLine = 26,
): SubtitleCueItem[] {
  const validSegments = segments.filter(
    (seg) =>
      seg.burmeseText.trim().length > 0 &&
      (seg.audioDurationSeconds > 0 || seg.timelineEndSeconds > seg.timelineStartSeconds),
  );

  const cues: SubtitleCueItem[] = [];
  for (const seg of validSegments) {
    const start = Math.max(0, seg.timelineStartSeconds);
    const end = Math.max(
      start + 0.4,
      seg.audioDurationSeconds > 0
        ? Math.min(seg.timelineEndSeconds, start + seg.audioDurationSeconds)
        : seg.timelineEndSeconds,
    );
    const wrapped = wrapMyanmarSubtitleLines(seg.burmeseText, maxGraphemesPerLine, 4);
    if (!wrapped) continue;

    const lines = wrapped.split('\n').filter(Boolean);
    // If more than 2 lines, split evenly into sequential readable cues across the voiceover duration
    if (lines.length > 2) {
      const chunks: string[] = [];
      for (let i = 0; i < lines.length; i += 2) {
        chunks.push(lines.slice(i, i + 2).join('\n'));
      }
      const totalDuration = Math.max(0.4, end - start);
      const totalChars = Math.max(1, chunks.reduce((acc, c) => acc + c.length, 0));
      let cursor = start;
      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const share = chunks[cIdx].length / totalChars;
        const nextEnd =
          cIdx === chunks.length - 1
            ? end
            : Math.round((cursor + totalDuration * share) * 1000) / 1000;
        cues.push({
          id: crypto.randomUUID(),
          index: cues.length,
          startSeconds: Math.round(cursor * 1000) / 1000,
          endSeconds: Math.max(cursor + 0.3, nextEnd),
          text: chunks[cIdx],
          segmentId: seg.id,
        });
        cursor = nextEnd;
      }
    } else {
      cues.push({
        id: crypto.randomUUID(),
        index: cues.length,
        startSeconds: Math.round(start * 1000) / 1000,
        endSeconds: Math.round(end * 1000) / 1000,
        text: wrapped,
        segmentId: seg.id,
      });
    }
  }

  return cues;
}

export function buildSrtContentFromCues(cues: SubtitleCueItem[]): string {
  const ordered = [...cues]
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startSeconds - b.startSeconds);

  return ordered
    .map((cue, idx) => {
      const start = Math.max(0, cue.startSeconds);
      const end = Math.max(start + 0.2, cue.endSeconds);
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${cue.text.trim()}\n`;
    })
    .join('\n');
}

export function buildSrtContentFromSegments(
  segments: RecapSegment[],
  maxGraphemesPerLine = 26,
): string {
  const cues = generateSubtitleCuesFromSegments(segments, maxGraphemesPerLine);
  return buildSrtContentFromCues(cues);
}

export function writeSubtitlesSrtFromCues(
  cues: SubtitleCueItem[],
  outputSrtPath: string,
): {outputSrtPath: string; cueCount: number; cues: SubtitleCueItem[]} {
  const normalizedCues = [...cues]
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .map((c, idx) => ({
      ...c,
      index: idx,
      startSeconds: Math.max(0, Math.round(c.startSeconds * 1000) / 1000),
      endSeconds: Math.max(
        Math.round(c.startSeconds * 1000) / 1000 + 0.2,
        Math.round(c.endSeconds * 1000) / 1000,
      ),
      text: c.text.trim(),
    }));

  const srt = buildSrtContentFromCues(normalizedCues);
  fs.mkdirSync(path.dirname(outputSrtPath), {recursive: true});
  fs.writeFileSync(outputSrtPath, srt, 'utf8');
  return {
    outputSrtPath,
    cueCount: normalizedCues.length,
    cues: normalizedCues,
  };
}

export function writeSubtitlesSrtFile(
  segments: RecapSegment[],
  outputSrtPath: string,
  maxGraphemesPerLine = 26,
): {outputSrtPath: string; cueCount: number; cues: SubtitleCueItem[]} {
  const cues = generateSubtitleCuesFromSegments(segments, maxGraphemesPerLine);
  if (cues.length === 0) {
    throw new Error('Cannot create SRT subtitles because no timed audio segments exist.');
  }
  return writeSubtitlesSrtFromCues(cues, outputSrtPath);
}

function getAssAlignment(position: SubtitlePosition): number {
  if (position === 'top') return 8;
  if (position === 'middle') return 5;
  return 2;
}

/**
 * Generates an ASS subtitle file using Myanmar Unicode + Noto Sans Myanmar,
 * exact video dimensions (PlayResX x PlayResY), BorderStyle=1 (clean black outline,
 * zero black background box), and user-configured size, color, outline, and position.
 * NEVER converts Myanmar Unicode to Zawgyi.
 */
export function writeAssSubtitlesFile(params: {
  segments: RecapSegment[];
  cues?: SubtitleCueItem[];
  outputAssPath: string;
  videoWidth: number;
  videoHeight: number;
  fontSize: SubtitleFontSize;
  color: SubtitleColor;
  outline?: SubtitleOutline;
  position?: SubtitlePosition;
}): {outputAssPath: string; cueCount: number} {
  assertNotoMyanmarFontAvailable();

  const outlineKey = params.outline ?? 'medium';
  const positionKey = params.position ?? 'bottom';
  const metrics = computeSubtitleMetrics(
    params.videoWidth,
    params.videoHeight,
    params.fontSize,
    outlineKey,
    positionKey,
  );

  const primaryColour = hexToAssColor(params.color, '00');
  const outlineColour = '&H00000000';
  const backColour = '&H00000000'; // Transparent — BorderStyle=1 draws clean outline with no dark box
  const alignment = getAssAlignment(positionKey);

  const sourceCues =
    params.cues && params.cues.length > 0
      ? params.cues
      : generateSubtitleCuesFromSegments(params.segments, metrics.maxGraphemesPerLine);

  const dialogueLines: string[] = [];
  for (const cue of sourceCues) {
    const start = Math.max(0, cue.startSeconds);
    const end = Math.max(start + 0.3, cue.endSeconds);
    const wrappedUnicode = wrapMyanmarSubtitleLines(
      cue.text,
      metrics.maxGraphemesPerLine,
      4,
    );
    if (!wrappedUnicode) continue;

    const assText = wrappedUnicode
      .replace(/\\/g, '\\\\')
      .replace(/\{/g, '(')
      .replace(/\}/g, ')')
      .replace(/\n/g, '\\N');

    dialogueLines.push(
      `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},NTDefault,,0,0,0,,${assText}`,
    );
  }

  if (dialogueLines.length === 0) {
    throw new Error('Cannot create ASS subtitles because no timed audio segments exist.');
  }

  const marginV = positionKey === 'middle' ? 0 : metrics.marginBottomPx;
  const assContent = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${metrics.videoWidth}`,
    `PlayResY: ${metrics.videoHeight}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: NTDefault,${NOTO_MYANMAR_FONT_NAME},${metrics.fontSizePx.toFixed(2)},${primaryColour},${primaryColour},${outlineColour},${backColour},0,0,0,0,100,100,0,0,1,${metrics.outlinePx.toFixed(2)},${metrics.shadowPx.toFixed(2)},${alignment},${metrics.marginXPx},${metrics.marginXPx},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...dialogueLines,
    '',
  ].join('\n');

  fs.mkdirSync(path.dirname(params.outputAssPath), {recursive: true});
  fs.writeFileSync(params.outputAssPath, assContent, 'utf8');
  return {
    outputAssPath: params.outputAssPath,
    cueCount: dialogueLines.length,
  };
}

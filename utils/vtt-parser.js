// utils/vtt-parser.js

/**
 * Parse WebVTT content into structured cues
 * @param {string} content - Raw VTT file content
 * @returns {{ header: string, cues: Array<{id: string, timestamp: string, text: string}> }}
 */
export function parseVTT(content) {
  const lines = content.trim().split('\n');
  const cues = [];
  let header = '';
  let i = 0;

  // Parse header (WEBVTT and any metadata)
  while (i < lines.length && !isTimestamp(lines[i])) {
    header += lines[i] + '\n';
    i++;
  }

  // Parse cues
  while (i < lines.length) {
    // Skip empty lines
    if (!lines[i].trim()) {
      i++;
      continue;
    }

    let cueId = '';
    let timestamp = '';
    let text = [];

    // Check if this line is a cue ID (not a timestamp)
    if (!isTimestamp(lines[i])) {
      cueId = lines[i].trim();
      i++;
    }

    // Next line should be timestamp
    if (i < lines.length && isTimestamp(lines[i])) {
      timestamp = lines[i].trim();
      i++;
    } else {
      // Invalid format, skip
      i++;
      continue;
    }

    // Collect text lines until empty line or next cue
    while (i < lines.length && lines[i].trim() && !isTimestamp(lines[i])) {
      // Check if next line looks like a cue ID (number or identifier before timestamp)
      if (i + 1 < lines.length && isTimestamp(lines[i + 1])) {
        break;
      }
      text.push(lines[i]);
      i++;
    }

    if (timestamp && text.length > 0) {
      cues.push({
        id: cueId,
        timestamp: timestamp,
        text: text.join('\n')
      });
    }
  }

  return { header: header.trim(), cues };
}

/**
 * Check if a line is a VTT timestamp
 * @param {string} line 
 * @returns {boolean}
 */
function isTimestamp(line) {
  if (!line) return false;
  // Match patterns like "00:00:00.000 --> 00:00:05.000" or "00:00.000 --> 00:05.000"
  return /^\d{2}:\d{2}[:.]\d{3}\s*-->\s*\d{2}:\d{2}[:.]\d{3}/.test(line.trim()) ||
         /^\d{2}:\d{2}:\d{2}[:.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[:.]\d{3}/.test(line.trim());
}

/**
 * Build VTT content from translated cues
 * @param {string} header - Original VTT header
 * @param {Array<{id: string, timestamp: string, text: string}>} cues - Translated cues
 * @returns {string} - Complete VTT content
 */
export function buildVTT(header, cues) {
  let vtt = header + '\n\n';

  for (const cue of cues) {
    if (cue.id) {
      vtt += cue.id + '\n';
    }
    vtt += cue.timestamp + '\n';
    vtt += cue.text + '\n\n';
  }

  return vtt.trim();
}

/**
 * Extract plain text from all cues for batch translation
 * @param {Array<{id: string, timestamp: string, text: string}>} cues 
 * @returns {string[]}
 */
export function extractTexts(cues) {
  return cues.map(cue => cue.text);
}

/**
 * Apply translated texts back to cues
 * @param {Array<{id: string, timestamp: string, text: string}>} cues 
 * @param {string[]} translatedTexts 
 * @returns {Array<{id: string, timestamp: string, text: string}>}
 */
export function applyTranslations(cues, translatedTexts) {
  return cues.map((cue, i) => ({
    ...cue,
    text: translatedTexts[i] || cue.text
  }));
}

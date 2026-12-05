export function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatInlineText(rawSegment) {
  if (!rawSegment || !rawSegment.trim()) return '';
  let html = esc(rawSegment);
  html = html.replace(/##([^#\n]+?)##/g, '<strong>$1</strong>');
  html = html.replace(/(^|\n)##[ \t]*([^\n]+)/g, '$1<strong>$2</strong>');
  html = html.replace(/(^|[\s(])##([^\s#\n]+)/g, '$1<strong>$2</strong>');
  html = html.replace(/__([^_\n]+?)__/g, '<em>$1</em>');
  html = html.replace(/(^|[\s(])__([^\s_\n]+)/g, '$1<em>$2</em>');
  html = html.replace(/^\n+|\n+$/g, '').replace(/\n/g, '<br>');
  return html;
}

export function formatLiveEditorHtml(rawText) {
  const src = String(rawText || '').replace(/\r\n?/g, '\n');
  if (!src) return '<br data-sentinel="1">';

  const tokenRe = /(\/\*[\s\S]*?\*\/|##[^#\n]+?##|__[^_\n]+?__)/g;
  let out = '';
  let lastIdx = 0;
  let m;

  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > lastIdx) {
      out += esc(src.slice(lastIdx, m.index));
    }
    const tok = m[0];
    if (tok.startsWith('/*')) {
      out += `<span class="md-heading">${esc(tok)}</span>`;
    } else if (tok.startsWith('##')) {
      out += `<span class="md-bold">${esc(tok)}</span>`;
    } else if (tok.startsWith('__')) {
      out += `<span class="md-italic">${esc(tok)}</span>`;
    } else {
      out += esc(tok);
    }
    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < src.length) {
    out += esc(src.slice(lastIdx));
  }
  if (src.endsWith('\n')) {
    out += '<br data-sentinel="1">';
  }
  return out;
}

export function parseBodySections(raw) {
  const parts = String(raw || '').split(/(\/\*[\s\S]*?\*\/)/g);
  let intro = '';
  const sections = [];
  let current = null;
  parts.forEach(part => {
    if (part.startsWith('/*') && part.endsWith('*/') && part.length >= 4) {
      current = {
        key: 'sec_' + (sections.length + 1),
        heading: part.slice(2, -2).trim(),
        content: ''
      };
      sections.push(current);
    } else if (current) {
      current.content += part;
    } else {
      intro += part;
    }
  });
  return { intro, sections };
}

export function serializeBodySections(intro, sections, allowEmptyHeading = false) {
  const out = [];
  if (intro && intro.trim()) out.push(intro.replace(/\s+$/, ''));
  sections.forEach(s => {
    const cleanHead = (s.heading || '').replace(/\/\*|\*\//g, '').trim();
    const cleanBody = (s.content || '').replace(/^\n+|\s+$/g, '');
    if (!cleanHead) {
      if (allowEmptyHeading) {
        out.push(cleanBody ? `/*  */\n${cleanBody}` : `/*  */`);
      } else if (cleanBody) {
        out.push(cleanBody);
      }
    } else {
      out.push(cleanBody ? `/* ${cleanHead} */\n${cleanBody}` : `/* ${cleanHead} */`);
    }
  });
  return out.join('\n');
}

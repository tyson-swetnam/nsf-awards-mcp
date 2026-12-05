/**
 * Minimal HTML-to-text conversion for NSF Project Outcomes Reports
 */

import { decodeHTML } from 'entities';

/**
 * Strip tags, turn block boundaries into line breaks and decode entities
 */
export function htmlToText(html: string): string {
  return (
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, '')
      // Some reports are cut off mid-tag; drop the dangling fragment
      .replace(/<[a-z!/][^>]*$/i, '')
      // Every HTML5 named and numeric entity (reports use &rsquo;, &mdash;,
      // &shy; and others), then plain spaces for non-breaking ones and no soft
      // hyphens, which only break text matching
      .replace(/&[#a-z0-9]+;?/gi, (match) => decodeHTML(match))
      .replace(/\u00a0/g, ' ')
      .replace(/\u00ad/g, '')
      .replace(/\r/g, '')
      // Source indentation and empty bullets carry no meaning in plain text
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/^- *$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

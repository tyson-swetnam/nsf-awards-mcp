/**
 * Unit tests for HTML-to-text conversion of Project Outcomes Reports
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { htmlToText } from '../../src/utils/html-utils';

describe('htmlToText', () => {
  it('drops source indentation and empty bullets', () => {
    expect(htmlToText('<div>\n\t\t<p>Findings</p>\n\t\t<ul><li></li></ul>\n\t</div>')).toBe(
      'Findings'
    );
  });

  it('drops a tag cut off at the end of the report', () => {
    expect(
      htmlToText('<p>Results were good.</p><a href="/por/images/photo.jpg" title="Summary')
    ).toBe('Results were good.');
  });

  it('keeps a literal less-than sign that is not a tag', () => {
    expect(htmlToText('<p>values < 5 were rare</p>')).toBe('values < 5 were rare');
  });

  it('strips tags and keeps their text', () => {
    expect(htmlToText('<span class="x">Hello <b>bold</b> <a href="#">world</a></span>')).toBe(
      'Hello bold world'
    );
  });

  it('ends block elements with a newline', () => {
    expect(htmlToText('<p>One</p><p>Two</p><div>Three</div><h2>Four</h2>Five')).toBe(
      'One\nTwo\nThree\nFour\nFive'
    );
  });

  it('turns table rows into lines', () => {
    expect(htmlToText('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>')).toBe(
      'ab\nc'
    );
  });

  it('turns <br> variants into newlines', () => {
    expect(htmlToText('a<br>b<BR/>c<br />d')).toBe('a\nb\nc\nd');
  });

  it('renders list items as bullets', () => {
    expect(htmlToText('<ul><li>First</li><li class="x">Second</li></ul>')).toBe(
      '- First\n- Second'
    );
  });

  it('removes script and style blocks with their contents', () => {
    expect(
      htmlToText(
        '<style>p { color: red; }</style><p>Text</p><SCRIPT type="x">alert("<p>no</p>")</SCRIPT>'
      )
    ).toBe('Text');
  });

  it('decodes named entities case-insensitively', () => {
    expect(
      htmlToText('Fish &amp; Chips &lt;b&gt; &quot;q&quot; &apos;a&apos; x&nbsp;y &AMP;')
    ).toBe('Fish & Chips <b> "q" \'a\' x y &');
  });

  it('decodes numeric and hex entities', () => {
    expect(htmlToText('&#8211; &#x2014; &#X41; &#39; &#233;')).toBe("– — A ' é");
  });

  it('decodes astral-plane numeric entities', () => {
    expect(htmlToText('&#128293;')).toBe('\u{1F525}');
  });

  it('leaves unknown named entities alone', () => {
    expect(htmlToText('&copy; &bogus; AT&T')).toBe('&copy; &bogus; AT&T');
  });

  it('does not decode entities into tags that are then stripped', () => {
    // Tags are stripped before entities are decoded, so escaped markup survives as text
    expect(htmlToText('&lt;p&gt;literal&lt;/p&gt;')).toBe('<p>literal</p>');
  });

  // TODO(src bug): String.fromCodePoint throws RangeError for code points
  // above 0x10FFFF, so one malformed entity crashes the whole conversion
  // (and getProjectOutcomes with it). Number.isFinite does not guard this.
  it('leaves out-of-range numeric entities alone instead of throwing', () => {
    expect(htmlToText('a &#99999999; b &#x110000; c')).toBe('a &#99999999; b &#x110000; c');
  });

  it('collapses whitespace around line breaks', () => {
    expect(htmlToText('\r\n  <p>One   </p>\t\n\n\n\n<p>Two</p>  \r\n')).toBe('One\n\nTwo');
  });

  it('keeps at most one blank line between paragraphs', () => {
    expect(htmlToText('<p>A</p><br><br><br><br><p>B</p>')).toBe('A\n\nB');
  });

  it('returns an empty string for markup without text', () => {
    expect(htmlToText('<div><p></p><br/></div>')).toBe('');
    expect(htmlToText('')).toBe('');
  });

  it('converts the real 1114898 Project Outcomes Report', () => {
    const body = JSON.parse(
      readFileSync(join(__dirname, '..', 'fixtures', 'award-1114898.json'), 'utf8')
    ) as { response: { award: { projectOutComesReport: string }[] } };
    const html = body.response.award[0].projectOutComesReport;

    const text = htmlToText(html);

    expect(html).toContain('<div class="porColContainerWBG">');
    expect(text).not.toMatch(/<\/?[a-z][^>]*>/i);
    expect(text.startsWith('In the past half century many thousands of homes')).toBe(true);
    expect(text).toContain('ponderosa pine (Pinus ponderosa) trees.');
    expect(text.endsWith('how humans r')).toBe(true);
    expect(text).not.toContain('\n');
  });
});

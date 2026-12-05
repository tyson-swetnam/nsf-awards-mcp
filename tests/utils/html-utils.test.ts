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

  it('decodes every HTML5 named entity and leaves unknown ones alone', () => {
    expect(htmlToText('&copy; &bogus; AT&T')).toBe('\u00a9 &bogus; AT&T');
    // Typographic punctuation common in real reports, and case-sensitive names
    expect(htmlToText('It&rsquo;s &ldquo;done&rdquo; &mdash; &Delta;&delta; &hellip;')).toBe(
      'It\u2019s \u201cdone\u201d \u2014 \u0394\u03b4 \u2026'
    );
  });

  it('drops soft hyphens and turns non-breaking spaces into spaces', () => {
    expect(htmlToText('UNM&shy;-CSI a&nbsp;b c\u00a0d e\u00adf')).toBe('UNM-CSI a b c d ef');
  });

  it('decodes an entity only once', () => {
    expect(htmlToText('&amp;rsquo; &amp;amp;')).toBe('&rsquo; &amp;');
  });

  it('does not decode entities into tags that are then stripped', () => {
    // Tags are stripped before entities are decoded, so escaped markup survives as text
    expect(htmlToText('&lt;p&gt;literal&lt;/p&gt;')).toBe('<p>literal</p>');
  });

  // Regression: String.fromCodePoint throws RangeError above 0x10FFFF, so one
  // malformed entity once crashed the whole conversion (and
  // getProjectOutcomes with it).
  it('replaces out-of-range numeric entities instead of throwing', () => {
    // As browsers do: U+FFFD REPLACEMENT CHARACTER
    expect(htmlToText('a &#99999999; b &#x110000; c')).toBe('a \ufffd b \ufffd c');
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

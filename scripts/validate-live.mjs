#!/usr/bin/env node
/**
 * Fast live smoke check of the built server. It completes a handshake on both
 * protocol eras, checks that tools/list has the 5 tools with output schemas,
 * and makes one call per tool against the real NSF Award API, checked through
 * structuredContent. It exits 1 on any failure.
 *
 * Usage: npm run validate:live   (builds first)
 * For the thorough suite, run npm run test:live.
 */
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const MODERN = '2026-07-28';
const TOOLS = [
  'get_award_details',
  'get_project_outcomes',
  'search_by_institution',
  'search_by_pi',
  'search_nsf_awards'
];

const serverParams = () => ({
  command: process.execPath,
  args: [new URL('../build/index.js', import.meta.url).pathname],
  env: { ...process.env, LOG_LEVEL: process.env.LOG_LEVEL || 'error' },
  stderr: 'inherit'
});

let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
  if (!ok) failures++;
};

const isSearch = (d) =>
  Array.isArray(d?.awards) && typeof d.totalResults === 'number' && typeof d.hasMore === 'boolean';

// Each case: tool, arguments, and a predicate on structuredContent
const cases = [
  [
    'search_nsf_awards',
    { keyword: 'wildfire', limit: 3 },
    (d) => isSearch(d) && d.returned === 3 && d.awards.every((a) => a.id && !('abstractText' in a))
  ],
  [
    'search_by_institution',
    { institutionName: 'University of Arizona', limit: 3 },
    (d) =>
      isSearch(d) &&
      d.returned > 0 &&
      d.awards.every((a) => a.awardeeName === 'University of Arizona')
  ],
  [
    'search_by_pi',
    { firstName: 'Tyson', lastName: 'Swetnam', limit: 5 },
    (d) =>
      isSearch(d) &&
      d.returned > 0 &&
      d.awards.every((a) => /Tyson/.test(a.pdPIName) && /Swetnam/.test(a.pdPIName))
  ],
  [
    'get_award_details',
    { awardId: '2632685' },
    (d) => d?.award?.id === '2632685' && typeof d.award.abstractText === 'string'
  ],
  [
    'get_project_outcomes',
    { awardId: '1114898' },
    (d) => d?.awardId === '1114898' && d.outcomesReport?.length > 200
  ]
];

async function connect(era) {
  const client =
    era === 'modern'
      ? new Client(
          { name: 'nsf-awards-validate', version: '1.0.0' },
          { versionNegotiation: { mode: { pin: MODERN } } }
        )
      : new Client({ name: 'nsf-awards-validate-legacy', version: '1.0.0' });
  await client.connect(new StdioClientTransport(serverParams()));
  return client;
}

async function run() {
  // Handshake and tools/list on both eras
  for (const era of ['legacy', 'modern']) {
    const client = await connect(era);
    try {
      const version = client.getNegotiatedProtocolVersion();
      check(
        client.getProtocolEra() === era && (era === 'legacy' || version === MODERN),
        `${era} handshake`,
        `${version} era=${client.getProtocolEra()}`
      );
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      check(
        JSON.stringify(names) === JSON.stringify(TOOLS) &&
          tools.every((t) => t.outputSchema?.type === 'object'),
        `${era} tools/list`,
        names.join(', ')
      );
    } finally {
      await client.close();
    }
  }

  // One call per tool (modern era)
  const client = await connect('modern');
  try {
    for (const [name, args, predicate] of cases) {
      const label = `${name} ${JSON.stringify(args)}`;
      try {
        const res = await client.callTool({ name, arguments: args });
        if (res.isError) {
          check(false, label, res.content?.[0]?.text?.slice(0, 200));
          continue;
        }
        const data = res.structuredContent;
        const summary = Array.isArray(data?.awards)
          ? `${data.returned} of ${data.totalResults} awards`
          : `keys: ${Object.keys(data ?? {})
              .slice(0, 6)
              .join(',')}`;
        check(Boolean(predicate(data)), label, summary);
      } catch (error) {
        check(false, label, error.message);
      }
    }
  } finally {
    await client.close();
  }
}

try {
  await run();
} catch (error) {
  check(false, 'run', error?.stack ?? String(error));
}
console.log(failures ? `\n${failures} failure(s)` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

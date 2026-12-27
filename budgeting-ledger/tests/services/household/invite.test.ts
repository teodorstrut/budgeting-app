/** The invite: written by the app, carried by a web page (docs/join/index.html), read by the app again. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { redirectSystemPath } from '@/app/+native-intent';
import { findInviteValues, INVITE_PAGE, makeInvite, readInvite, readInviteValues } from '@/services/household/invite';

const INVITE = {
  project: { projectId: 'my-budget-1a2b3', apiKey: `AIza${'x-_'.repeat(11)}yz`, appId: '1:123456789012:web:0123456789abcdef012345' },
  ownerPublicKey: 'ab'.repeat(32),
};
const LINK = makeInvite(INVITE);

/** Opens the web page with this address and gives the address of its button, or null if it shows none. */
const openPage = (address: string): string | null => {
  const html = fs.readFileSync(path.join(__dirname, '../../../../docs/join/index.html'), 'utf8');
  const parts: Record<string, { hidden?: boolean; href?: string }> = { invite: {}, 'no-invite': {}, open: {} };
  const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.indexOf('</script>'));
  vm.runInNewContext(script, {
    location: { hash: new URL(address).hash }, window: { addEventListener: () => {} },
    document: { getElementById: (id: string) => parts[id] },
  });
  expect(parts['no-invite'].hidden).toBe(!parts.invite.hidden);
  return parts.invite.hidden ? null : parts.open.href!;
};

/** What the join screen gets from a link: the router hands it the values after the "?". */
const screenValues = (link: string) =>
  Object.fromEntries(new URL(redirectSystemPath({ path: link, initial: true }), 'https://app').searchParams);

it('keeps the settings behind the "#", where no server sees them', () => {
  expect(LINK.startsWith(`${INVITE_PAGE}#v=1&`)).toBe(true);
  expect(new URL(LINK).search).toBe('');
});

it.each([
  ['the link itself', LINK],
  ['the button on the web page', openPage(LINK)!],
])('opens the join screen from %s', (_, link) => {
  expect(redirectSystemPath({ path: link, initial: true })).toMatch(/^\/join\?v=1&/);
  expect(readInviteValues(screenValues(link))).toEqual({ ok: true, invite: INVITE });
});

it('leaves every other link alone', () => {
  for (const other of ['/', '/settings', 'budgetingledger://history', 'https://example.com/?join=1']) {
    expect(redirectSystemPath({ path: other, initial: false })).toBe(other);
  }
});

it('reads a pasted message with the link in it', () => {
  expect(readInvite(`Join my household in Budgeting Ledger:\n${LINK}\nSee you!`)).toEqual({ ok: true, invite: INVITE });
  expect(readInvite(` ${openPage(LINK)} `)).toEqual({ ok: true, invite: INVITE });
});

it.each([
  ['nothing', ''],
  ['another link', 'https://example.com/join/'],
  ['a link that was cut off', LINK.slice(0, -5)],
  ['no key', LINK.replace(/&k=[^&]*/, '')],
  ['a project that cannot exist', LINK.replace('my-budget-1a2b3', 'x')],
  ['an owner key that is no key', LINK.replace('ab'.repeat(32), 'zz'.repeat(32))],
  ['no version', LINK.replace('v=1&', '')],
  ['broken signs', `${INVITE_PAGE}#v=1&p=%E0%A4%A&k=1`],
  ['a name without a value', `${INVITE_PAGE}#v`],
])('refuses %s', (_, text) => {
  expect(readInvite(text)).toEqual({ ok: false, reason: 'not-an-invite' });
});

it('says when the invite was made by a newer app', () => {
  expect(readInvite(LINK.replace('v=1', 'v=2'))).toEqual({ ok: false, reason: 'newer' });
  expect(openPage(LINK.replace('v=1', 'v=2'))).toMatch(/^budgetingledger:\/\/join\?v=2&/);
});

it('refuses values that are not text, as a router can give them', () => {
  expect(readInviteValues({ ...findInviteValues(LINK), k: ['a', 'b'] })).toEqual({ ok: false, reason: 'not-an-invite' });
});

it('the web page only ever opens the join screen, and the app refuses what is not an invite', () => {
  expect(openPage(INVITE_PAGE)).toBeNull();
  const strange = openPage(`${INVITE_PAGE}#v=1&"><b>`)!;
  expect(strange).toBe('budgetingledger://join?v=1&%22%3E%3Cb%3E');
  expect(readInvite(strange)).toEqual({ ok: false, reason: 'not-an-invite' });
  expect(openPage(`${INVITE_PAGE}#javascript:alert(1)`)).toBeNull();
});

it('the app claims exactly the address of the web page', () => {
  const [{ autoVerify, data }] = require('@/app.config').expo.android.intentFilters;
  expect(autoVerify).toBe(true);
  expect(INVITE_PAGE).toBe(`${data[0].scheme}://${data[0].host}${data[0].pathPrefix}/`);
});

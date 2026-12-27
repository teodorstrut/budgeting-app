import { wrongFields, type ProjectSettings } from './projectSettings';

/**
 * The invite (docs/v2/PLAN.md 2.8): a web link with the project's settings and the owner's public key. It
 * holds no secret. Everything after "#" stays in the browser, so the web page never receives it.
 */
export interface Invite {
  project: ProjectSettings;
  /** Proves later that the household key came from this owner. */
  ownerPublicKey: string;
}

/** docs/join/index.html of this repository, shown by GitHub Pages. */
export const INVITE_PAGE = 'https://teodorstrut.github.io/budgeting-app/join/';
const VERSION = '1';
const PUBLIC_KEY = /^[0-9a-f]{64}$/;

export const makeInvite = ({ project, ownerPublicKey }: Invite): string => {
  const values = { v: VERSION, p: project.projectId, k: project.apiKey, a: project.appId, o: ownerPublicKey };
  return `${INVITE_PAGE}#${Object.entries(values).map(([name, value]) => `${name}=${value}`).join('&')}`;
};

export type InviteResult = { ok: true; invite: Invite } | { ok: false; reason: 'not-an-invite' | 'newer' };

/** Reads the values of an invite. They come from outside, so anything unexpected is refused. */
export const readInviteValues = (values: Record<string, unknown>): InviteResult => {
  const text = (name: string): string => (typeof values[name] === 'string' ? (values[name] as string) : '');
  if (/^\d+$/.test(text('v')) && text('v') !== VERSION) return { ok: false, reason: 'newer' };
  const project = { projectId: text('p'), apiKey: text('k'), appId: text('a') };
  const ownerPublicKey = text('o');
  if (text('v') !== VERSION || wrongFields(project).length > 0 || !PUBLIC_KEY.test(ownerPublicKey)) {
    return { ok: false, reason: 'not-an-invite' };
  }
  return { ok: true, invite: { project, ownerPublicKey } };
};

/** The values in a link, also in the middle of a message. Null if there is none. */
export const findInviteValues = (text: string): Record<string, string> | null => {
  const found = text.match(/(?:\/join\/?|\/\/join\/?)[#?]([\w=&.:%-]+)/)?.[1];
  if (!found) return null;
  return Object.fromEntries(
    found.split('&').map((pair) => {
      const [name, value = ''] = pair.split('=');
      try {
        return [name, decodeURIComponent(value)];
      } catch {
        return [name, ''];
      }
    })
  );
};

/** For "Paste an invite link instead". */
export const readInvite = (text: string): InviteResult => readInviteValues(findInviteValues(text) ?? {});

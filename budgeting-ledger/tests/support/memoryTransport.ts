/**
 * The household's cloud in memory, for tests of code that talks to it. It behaves like Firestore with our
 * security rules as far as SyncTransport and HouseholdActions go; transportContract.ts and actionsContract.ts in
 * tests/services/household prove that by running the same tests against both.
 */
import type { HouseholdActions, JoinRequest, Membership } from '@/services/household/householdActions';
import {
  MAX_BATCH, TransportError, type CloudCategory, type CloudHousehold, type CloudHouseholdStatus, type CloudMember,
  type CloudTransaction, type SyncTransport,
} from '@/services/household/syncTransport';

export interface CloudSeed {
  /** Left out: the project has no household yet. */
  household?: CloudHousehold;
  status?: CloudHouseholdStatus;
  members: CloudMember[];
  categories: CloudCategory[];
  /** By person. */
  transactions?: Record<string, CloudTransaction[]>;
}

export class MemoryCloud {
  offline = false;
  private seed: CloudSeed = { members: [], categories: [] };
  private requests = new Map<string, JoinRequest>();
  private keys = new Map<string, string>();
  private transactions = new Map<string, Map<string, CloudTransaction>>();
  /** Microseconds, like Firestore. Every write moves it on. */
  private clock = BigInt(Date.UTC(2026, 0, 1)) * BigInt(1000);

  setUp(seed: CloudSeed): void {
    this.seed = structuredClone(seed);
    this.transactions.clear();
    this.requests.clear();
    this.keys.clear();
    for (const [uid, list] of Object.entries(seed.transactions ?? {})) {
      this.transactions.set(uid, new Map(list.map((t) => [t.remoteId, t])));
    }
  }

  private now(): string {
    this.clock += BigInt(1);
    const [seconds, micros] = [this.clock / BigInt(1_000_000), this.clock % BigInt(1_000_000)];
    return `${new Date(Number(seconds) * 1000).toISOString().slice(0, 19)}.${micros.toString().padStart(6, '0')}000Z`;
  }

  /** The connection of one person, or of somebody who is not signed in (null). */
  as(uid: string | null): SyncTransport & HouseholdActions {
    const find = (id: string | null) => this.seed.members.find((m) => m.uid === id);
    const member = () => find(uid);
    const answer = async <T>(allowed: () => boolean, work: () => T): Promise<T> => {
      if (this.offline) throw new TransportError('offline', 'no connection');
      if (!allowed()) throw new TransportError('refused', 'refused by the rules');
      return structuredClone(work());
    };
    const active = () => member()?.status === 'active';
    const owner = () => active() && this.seed.household?.ownerUid === uid;
    const ended = () => !!this.seed.status?.endedAt;
    const text = (value: string, max: number) => value.length > 0 && value.length <= max;
    const sameKey = (keyVersion: number, keyCheck: string, ownerPublicKey: string) => {
      const h = this.seed.household!;
      return h.keyVersion === keyVersion && h.keyCheck === keyCheck && h.ownerPublicKey === ownerPublicKey;
    };
    const takeOut = (id: string, status: 'left' | 'removed') => {
      Object.assign(find(id)!, { status, updatedAt: this.now() });
      this.keys.delete(id);
      this.requests.delete(id);
    };

    return {
      getHousehold: () => answer(active, () => this.seed.household!),
      getHouseholdStatus: () => answer(() => uid !== null, () => this.seed.status!),
      getMembers: () => answer(active, () => this.seed.members),
      getCategories: () => answer(active, () => this.seed.categories),
      getTransactions: async (memberUid, after, limit) => {
        if (limit < 1 || limit > MAX_BATCH) throw new RangeError(`limit: ${limit}`);
        const key = (t: { serverTime: string; remoteId: string }) => `${t.serverTime} ${t.remoteId}`;
        return answer(() => active() || (uid !== null && uid === memberUid), () =>
          [...(this.transactions.get(memberUid)?.values() ?? [])]
            .filter((t) => !after || key(t) > key({ serverTime: after.serverTime, remoteId: after.lastRemoteId }))
            .sort((a, b) => (key(a) < key(b) ? -1 : 1))
            .slice(0, limit)
        );
      },
      sendTransactions: async (changes) => {
        if (changes.length > MAX_BATCH) throw new RangeError(`${changes.length} transactions`);
        if (changes.length === 0) return;
        const valid = () => changes.every(({ encryptedData: d }) => d === null || (d.length > 0 && d.length <= 8000));
        await answer(() => active() && valid(), () => {
          const serverTime = this.now();
          const mine = this.transactions.get(uid!) ?? new Map<string, CloudTransaction>();
          changes.forEach(({ remoteId, encryptedData }) => mine.set(remoteId, { remoteId, encryptedData, serverTime }));
          this.transactions.set(uid!, mine);
        });
      },

      createHousehold: ({ displayName, monthStartDay, keyCheck, ownerPublicKey }) =>
        answer(() => uid !== null && (!this.seed.household || (owner() && sameKey(1, keyCheck, ownerPublicKey))) && text(displayName, 60), () => {
          if (this.seed.household) {
            this.seed.household.monthStartDay = monthStartDay;
            Object.assign(member()!, { displayName, updatedAt: this.now() });
            return;
          }
          this.seed.household = { ownerUid: uid!, monthStartDay, keyVersion: 1, keyCheck, ownerPublicKey };
          this.seed.status = { keyVersion: 1, endedAt: null };
          this.seed.members = [{
            uid: uid!, email: `${uid}@example.com`, displayName, role: 'owner', status: 'active', updatedAt: this.now(),
            deletionsClearedBefore: null, transactionsDeletedAt: null,
          }];
        }),
      getMyMembership: () =>
        answer(() => uid !== null, (): Membership | null => {
          const mine = member();
          return mine ? { role: mine.role, status: mine.status, encryptedKey: this.keys.get(uid!) ?? null } : null;
        }),
      askToJoin: ({ displayName, publicKey }) =>
        answer(() => uid !== null && !ended() && text(displayName, 60) && text(publicKey, 64), () => {
          this.requests.set(uid!, { uid: uid!, email: `${uid}@example.com`, displayName, publicKey, createdAt: this.now() });
        }),
      getMyRequest: () => answer(() => uid !== null, () => this.requests.get(uid!) ?? null),
      withdrawMyRequest: () => answer(() => uid !== null, () => void this.requests.delete(uid!)),
      leave: () => answer(() => active() && (!owner() || ended()), () => takeOut(uid!, 'left')),
      deleteMyData: async () => {
        await answer(() => uid !== null, () => void this.requests.delete(uid!));
        if (!member()) return;
        await answer(() => member()!.role !== 'owner' || ended(), () => {
          takeOut(uid!, 'left');
          Object.assign(member()!, { status: 'deleted', email: null, displayName: null, deletionsClearedBefore: null });
        });
        await answer(() => true, () => void this.transactions.delete(uid!));
      },

      getJoinRequests: () => answer(owner, () => [...this.requests.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))),
      approve: (request, role, encryptedKey) => {
        const asked = this.requests.get(request.uid);
        const known = find(request.uid);
        const allowed = () =>
          owner() && !ended() && request.uid !== uid && known?.status !== 'deleted' && text(encryptedKey, 200) &&
          asked?.email === request.email && asked.displayName === request.displayName;
        return answer(allowed, () => {
          const { email, displayName } = request;
          const entry = { uid: request.uid, email, displayName, role, status: 'active' as const, updatedAt: this.now() };
          if (known) Object.assign(known, entry);
          else this.seed.members.push({ ...entry, deletionsClearedBefore: null, transactionsDeletedAt: null });
          this.keys.set(request.uid, encryptedKey);
          this.requests.delete(request.uid);
        });
      },
      decline: (id) => answer(() => owner() || (uid !== null && uid === id), () => void this.requests.delete(id)),
      setRole: (id, role) =>
        answer(() => owner() && id !== uid && find(id)?.status === 'active', () => void Object.assign(find(id)!, { role, updatedAt: this.now() })),
      remove: (id) => answer(() => owner() && id !== uid && find(id)?.status === 'active', () => takeOut(id, 'removed')),

      countTransactions: (id) =>
        answer(() => active() || (uid !== null && uid === id), () =>
          [...(this.transactions.get(id)?.values() ?? [])].filter((t) => t.encryptedData !== null).length
        ),
      deleteTransactionsOf: async (id) => {
        const allowed = () => owner() && !!find(id) && find(id)!.status !== 'active';
        await answer(allowed, () => void this.transactions.delete(id));
        await answer(allowed, () => {
          const time = this.now();
          Object.assign(find(id)!, { transactionsDeletedAt: time, updatedAt: time });
        });
      },

      startKeyReset: (key) =>
        answer(() => owner() && (key.keyVersion === this.seed.household!.keyVersion + 1 || sameKey(key.keyVersion, key.keyCheck, key.ownerPublicKey)), () => {
          Object.assign(this.seed.household!, key);
          this.seed.status!.keyVersion = key.keyVersion;
        }),
      markAsEnded: () => answer(() => owner() && !ended(), () => void (this.seed.status!.endedAt = this.now())),
      removeEverythingShared: async () => {
        await answer(owner, () =>
          this.seed.members.filter((m) => m.uid !== uid && m.status === 'active').forEach((m) => takeOut(m.uid, 'removed'))
        );
        await answer(owner, () => this.requests.clear());
        for (const { uid: id } of this.seed.members) await answer(owner, () => void this.transactions.delete(id));
        await answer(owner, () => void (this.seed.categories = []));
      },
    };
  }
}

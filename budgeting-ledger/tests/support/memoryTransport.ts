/**
 * The household's cloud in memory, for tests of code that talks to it. It behaves like Firestore with our
 * security rules as far as SyncTransport goes; tests/services/household/transportContract.ts proves that by
 * running the same tests against both.
 */
import {
  MAX_BATCH, TransportError, type CloudCategory, type CloudHousehold, type CloudHouseholdStatus, type CloudMember,
  type CloudTransaction, type SyncTransport,
} from '@/services/household/syncTransport';

export interface CloudSeed {
  household: CloudHousehold;
  status: CloudHouseholdStatus;
  members: CloudMember[];
  categories: CloudCategory[];
  /** By person. */
  transactions?: Record<string, CloudTransaction[]>;
}

export class MemoryCloud {
  offline = false;
  private seed: CloudSeed | null = null;
  private transactions = new Map<string, Map<string, CloudTransaction>>();
  /** Microseconds, like Firestore. Every write moves it on. */
  private clock = BigInt(Date.UTC(2026, 0, 1)) * BigInt(1000);

  setUp(seed: CloudSeed): void {
    this.seed = structuredClone(seed);
    this.transactions.clear();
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
  as(uid: string | null): SyncTransport {
    const member = () => this.seed?.members.find((m) => m.uid === uid);
    const answer = async <T>(allowed: () => boolean, work: () => T): Promise<T> => {
      if (this.offline) throw new TransportError('offline', 'no connection');
      if (!this.seed || !allowed()) throw new TransportError('refused', 'refused by the rules');
      return structuredClone(work());
    };
    const active = () => member()?.status === 'active';

    return {
      getHousehold: () => answer(active, () => this.seed!.household),
      getHouseholdStatus: () => answer(() => member() !== undefined, () => this.seed!.status),
      getMembers: () => answer(active, () => this.seed!.members),
      getCategories: () => answer(active, () => this.seed!.categories),
      getTransactions: async (memberUid, after, limit) => {
        if (limit < 1 || limit > MAX_BATCH) throw new RangeError(`limit: ${limit}`);
        const key = (t: { serverTime: string; remoteId: string }) => `${t.serverTime} ${t.remoteId}`;
        return answer(active, () =>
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
    };
  }
}

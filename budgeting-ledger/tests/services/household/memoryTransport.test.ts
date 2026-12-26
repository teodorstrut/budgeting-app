import { MemoryCloud } from '../../support/memoryTransport';
import { testTransport } from './transportContract';

const cloud = new MemoryCloud();
testTransport({ setUp: async (seed) => cloud.setUp(seed), as: (uid) => cloud.as(uid) });

it('can be offline', async () => {
  cloud.offline = true;
  await expect(cloud.as('ann').getHousehold()).rejects.toMatchObject({ reason: 'offline' });
});

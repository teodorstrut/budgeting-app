import { MemoryCloud, type CloudSeed } from '../../support/memoryTransport';
import { testActions } from './actionsContract';
import { testTransport } from './transportContract';

const cloud = new MemoryCloud();
const testCloud = { setUp: async (seed: CloudSeed) => cloud.setUp(seed), as: (uid: string | null) => cloud.as(uid) };
testTransport(testCloud);
testActions(testCloud);

it('can be offline', async () => {
  cloud.offline = true;
  await expect(cloud.as('ann').getHousehold()).rejects.toMatchObject({ reason: 'offline' });
});

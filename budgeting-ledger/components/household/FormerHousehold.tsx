import React, { useEffect } from 'react';
import { useRouter } from 'expo-router';
import type { Household } from '../../database/repositories/householdRepository';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { setupProgress } from '../../services/household/setupProgress';
import { markNewsAsSeen } from '../../services/household/news';
import { Button, Hero } from '../ui/screenParts';
import { Lead, Line, LinkButton, ProblemBanner, Section } from './parts';

const ENDINGS = {
  'key-reset': { title: 'The household key was reset', lead: 'The owner made a new key, so everybody joins again. Ask the owner for a new invite.' },
  removed: { title: 'You were removed from the household', lead: 'The owner removed you. Sharing has stopped on this phone.' },
  disconnected: { title: 'You left the household', lead: 'Sharing has stopped on this phone.' },
  ended: { title: 'The household has ended', lead: 'The owner ended it. Sharing has stopped on this phone.' },
};

/** After sharing has ended on this phone: what changed, and the ways on. */
export function FormerHousehold({ household }: { household: Household }) {
  const router = useRouter();
  const { run, working, problem } = useHouseholdFlow();
  const ending = household.lastError === 'key-reset' ? 'key-reset' : (household.status as 'removed' | 'disconnected' | 'ended');
  useEffect(markNewsAsSeen, []);

  return (
    <>
      <Hero icon="chain-broken" tone="neutral" {...ENDINGS[ending]} />
      <ProblemBanner problem={problem} />
      <Section title="What changed on this phone">
        <Line title="Your own transactions are still here" />
        <Line title="Your linked categories are now private, with their last name and budget" />
        <Line title="Other people's transactions were removed from this phone" />
        <Line title="You can't read or change anything in the household" />
      </Section>
      {ending !== 'ended' && <Lead>To join again, the owner has to approve you.</Lead>}
      <Button label="OK" onPress={() => router.back()} testID="former-ok" />
      <Button label={ending === 'ended' ? 'Join another household' : 'Join a household again'} onPress={() => router.push('/join')} kind="secondary" testID="former-join" />
      <LinkButton
        label={working ? 'One moment…' : 'Set up my own household'}
        onPress={() =>
          run('forget', async (flows) => {
            await flows.forgetHousehold();
            setupProgress.start({ as: 'owner', step: 'before' });
            router.push('/household/setup');
          })
        }
        testID="former-set-up"
      />
      <LinkButton label="Delete my account" onPress={() => router.push('/household/delete-account')} testID="former-delete-account" danger />
    </>
  );
}

/** The project does not answer any more. */
export function LostHousehold() {
  const { run, working, problem } = useHouseholdFlow();
  return (
    <>
      <Hero icon="question" tone="warning" title="The household can't be found" lead="Its cloud project may have been deleted. Your own transactions stay on this phone." />
      <ProblemBanner problem={problem} />
      <Button label={working === 'look' ? 'Looking…' : 'Look again'} onPress={() => run('look', async (flows) => void (await flows.lookAtHousehold()))} disabled={working !== null} testID="lost-look" />
      <Lead>{"If it is really gone, stop sharing. Your linked categories become private, and other people's transactions are removed from this phone."}</Lead>
      <Button label="Stop sharing on this phone" onPress={() => run('forget', (flows) => flows.forgetHousehold())} disabled={working !== null} kind="danger" testID="lost-stop" />
    </>
  );
}

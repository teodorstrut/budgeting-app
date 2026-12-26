import React from 'react';
import { useRouter } from 'expo-router';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import type { UnfinishedAction } from '../../services/household/unfinished';
import { confirmDialog } from '../../utils/confirmDialog';
import { Button, Hero } from '../ui/screenParts';
import { LinkButton, ProblemBanner } from './parts';

const TITLES: Record<UnfinishedAction['action'], string> = {
  reset: "The reset isn't finished",
  end: "Ending the household isn't finished",
  'delete-account': "Your account isn't deleted completely",
  'delete-transactions': 'Some shared transactions are not deleted yet',
};

/** A long action stopped halfway. Until it is finished, the household offers nothing else. */
export function FinishAction({ unfinished }: { unfinished: UnfinishedAction }) {
  const router = useRouter();
  const { run, working, problem } = useHouseholdFlow();
  const finish = () => {
    // It needs the password again.
    if (unfinished.action === 'delete-account') return router.push('/household/delete-account');
    return run('finish', async (flows) => {
      // If the sign-in ran out, this brings up the sign-in screen.
      await flows.lookAtHousehold();
      if (unfinished.action === 'reset') await flows.resetKey();
      else if (unfinished.action === 'end') await flows.endHousehold();
      else await flows.deleteTransactionsOf(unfinished.uid);
    });
  };
  const forget = () =>
    confirmDialog(
      'Forget the household on this phone?',
      'Your own data stays. What is not finished in the cloud stays as it is.',
      () => void run('forget', (flows) => flows.forgetHousehold()),
      'Forget it'
    );
  return (
    <>
      <Hero icon="hourglass-half" tone="warning" title={TITLES[unfinished.action]} lead="It stopped halfway, for example because the connection broke. Finish it now." />
      <ProblemBanner problem={problem} />
      <Button label={working ? 'One moment… Keep the app open' : 'Finish'} onPress={finish} disabled={working !== null} testID="unfinished-finish" />
      <LinkButton label="Forget the household on this phone" onPress={forget} testID="unfinished-forget" danger />
    </>
  );
}

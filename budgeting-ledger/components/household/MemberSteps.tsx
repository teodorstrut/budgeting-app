import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import type { SetupProgress } from '../../services/household/setupProgress';
import type { Approval } from '../../services/household/joinFlow';
import { Banner, Button } from '../ui/screenParts';
import { AccountStep, VerifyStep } from './AccountSteps';
import { CheckCode, Intro, Lead, Line, LinkButton, ProblemBanner, Section } from './parts';
import { WordsStep } from './WordsStep';

interface MemberStepsProps {
  setup: SetupProgress;
  onJoined: () => void;
}

const ANSWERS: Partial<Record<Approval, { title: string; text: string }>> = {
  waiting: { title: 'Not approved yet', text: 'The owner sees your request the next time they open the app.' },
  declined: { title: "The owner didn't accept your request", text: 'If you think this is a mistake, talk to them and ask again.' },
  ended: { title: 'The household has ended', text: 'Its owner ended it, so nobody can join any more.' },
  lost: { title: "This phone couldn't open the household key", text: 'Your invite may be old. Ask the owner for a new one, open it, and ask again.' },
};

function WaitingStep({ setup, onJoined }: MemberStepsProps) {
  const router = useRouter();
  const { run, working, problem } = useHouseholdFlow();
  const [answer, setAnswer] = useState<Approval | null>(null);

  const check = () =>
    run('check', async (flows) => {
      const found = await flows.checkApproval();
      if (found === 'joined') onJoined();
      else setAnswer(found);
    });
  const askAgain = () =>
    run('ask', async (flows) => {
      await flows.askToJoin();
      setAnswer(null);
    });
  useEffect(() => {
    void check();
    // Once, when the app or the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notice = answer && ANSWERS[answer];
  const canAskAgain = answer === 'declined' || answer === 'lost';
  return (
    <>
      <Intro step="Step 4 of 4" title={canAskAgain || answer === 'ended' ? 'Your request' : 'Waiting for the owner'}>
        Your request is sent. When the owner approves it, this phone gets the household key.
      </Intro>
      <ProblemBanner problem={problem} />
      {notice && <Banner tone={answer === 'waiting' ? 'neutral' : 'warning'} title={notice.title} text={notice.text} testID={`waiting-${answer}`} />}
      <Section title="Join request sent as">
        <Line title={setup.name ?? ''} text={setup.email} />
        <CheckCode code={setup.checkCode ?? ''} text="Read it to the owner. Theirs must match." />
      </Section>
      <Lead>The owner sees your request the next time they open the app. This phone asks again each time you open this screen.</Lead>
      {answer === 'ended' ? (
        <Button label="Close" onPress={() => run('start-over', (flows) => flows.startOver())} disabled={working !== null} testID="waiting-close" />
      ) : canAskAgain ? (
        <Button label={working ? 'One moment…' : 'Ask again'} onPress={askAgain} disabled={working !== null} testID="waiting-ask" />
      ) : (
        <Button label={working ? 'Checking…' : 'Check again'} onPress={check} disabled={working !== null} testID="waiting-check" />
      )}
      <Button
        label="Sign out"
        onPress={() => run('sign-out', (flows) => flows.signOutWhileWaiting())}
        disabled={working !== null}
        kind="secondary"
        testID="waiting-sign-out"
      />
      <LinkButton label="Delete my account" onPress={() => router.push('/household/delete-account')} testID="waiting-delete" danger />
    </>
  );
}

/** Somebody who joins, at the step where they are. */
export function MemberSteps({ setup, onJoined }: MemberStepsProps) {
  const { run, working } = useHouseholdFlow();
  if (setup.step === 'words') return <WordsStep onUnlocked={onJoined} />;
  if (setup.step === 'waiting') return <WaitingStep setup={setup} onJoined={onJoined} />;
  if (setup.step === 'verify') return <VerifyStep setup={setup} step="Step 3 of 4" />;
  return (
    <>
      <Banner tone="good" title="Invite accepted" text={`You're joining the household on project ${setup.project?.projectId}.`} />
      <AccountStep setup={setup} step="Step 2 of 4" title="Create your account" lead="Choose your own email and password. The owner never sees your password." />
      <LinkButton
        label={working ? 'One moment…' : "Don't join"}
        onPress={() => run('start-over', (flows) => flows.startOver())}
        testID="join-cancel"
      />
    </>
  );
}

import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { ContinueSetup } from '../../components/household/OwnerSetup';
import { DeleteProject } from '../../components/household/DeleteProject';
import { FinishAction } from '../../components/household/FinishAction';
import { FormerHousehold, LostHousehold } from '../../components/household/FormerHousehold';
import { HouseholdView } from '../../components/household/HouseholdView';
import { MemberSteps } from '../../components/household/MemberSteps';
import { HouseholdScreen, Intro, Lead, Line, LinkButton, Section } from '../../components/household/parts';
import { NeedsKey, SignInAgain } from '../../components/household/SignInAgain';
import { Banner, Button, Hero } from '../../components/ui/screenParts';
import { useHousehold } from '../../hooks/useHousehold';
import { setupProgress } from '../../services/household/setupProgress';

/** What a household is, and the three ways into one. */
function Start({ onSetUp }: { onSetUp: () => void }) {
  const router = useRouter();
  return (
    <>
      <Intro title="Share your budget">
        Your budget lives on your phone. Share a copy through a private cloud that only your household can use.
      </Intro>
      <Section title="Household cloud">
        <Lead>
          Your own private Firebase project. Your transactions, categories and budgets are encrypted on your phone before they are uploaded.
        </Lead>
        <Lead>Free · End-to-end encrypted · 15 min setup</Lead>
      </Section>
      <Banner
        tone="neutral"
        title="Only your household can read your transactions, categories and budgets"
        text="Not the app's developer, and not Firebase. Not encrypted: names, emails, roles, the month start day and the time of each change."
      />
      <Button label="Set up Household cloud" onPress={onSetUp} testID="household-set-up" />
      <Button label="I'm joining someone else's household" onPress={() => router.push('/join')} kind="secondary" testID="household-join" />
      <LinkButton label="I'm in a household, this is a new phone" onPress={() => router.push('/household/new-phone')} testID="household-new-phone" />
    </>
  );
}

export default function HouseholdHome() {
  const router = useRouter();
  const { setup, household, members, unfinished } = useHousehold();
  const [justJoined, setJustJoined] = useState(false);
  const goToSetup = () => router.push('/household/setup');

  const isSignedOut = household?.status === 'connected' && household.lastError === 'signed-out';
  if (unfinished && !isSignedOut) {
    return (
      <HouseholdScreen>
        <FinishAction unfinished={unfinished} />
      </HouseholdScreen>
    );
  }
  if (setup?.as === 'owner' && setup.step !== 'words') {
    return (
      <HouseholdScreen>
        <ContinueSetup setup={setup} onContinue={goToSetup} />
      </HouseholdScreen>
    );
  }
  if (setup) {
    return (
      <HouseholdScreen>
        <MemberSteps setup={setup} onJoined={() => setJustJoined(true)} />
      </HouseholdScreen>
    );
  }
  if (justJoined) {
    return (
      <HouseholdScreen>
        <Hero icon="check" tone="good" title="You're in" lead="This phone has the household key now. Your own entries stay yours." />
        <Section>
          <Line title="The key is stored securely on this phone" />
          <Line title="Did you change phones? Use only this one from now on, and reset the app on the old one" />
        </Section>
        <Button label="Open my household" onPress={() => setJustJoined(false)} testID="joined-continue" />
      </HouseholdScreen>
    );
  }
  if (household && (household.status === 'restored' || isSignedOut)) {
    return (
      <HouseholdScreen>
        <SignInAgain household={household} />
      </HouseholdScreen>
    );
  }
  if (household?.status === 'connected') {
    const view = {
      'not-found': <LostHousehold />,
      key: <NeedsKey household={household} />,
    }[household.lastError ?? ''];
    return (
      <HouseholdScreen>
        {view ?? <HouseholdView household={household} members={members} />}
      </HouseholdScreen>
    );
  }
  if (household) {
    return (
      <HouseholdScreen>
        {household.status === 'ended' && household.myRole === 'owner' ? <DeleteProject projectId={household.projectId} /> : <FormerHousehold household={household} />}
      </HouseholdScreen>
    );
  }
  return (
    <HouseholdScreen>
      <Start
        onSetUp={() => {
          setupProgress.start({ as: 'owner', step: 'before' });
          goToSetup();
        }}
      />
    </HouseholdScreen>
  );
}

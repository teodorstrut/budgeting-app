import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Field, HouseholdScreen, Intro, LinkButton, ProblemBanner } from '../components/household/parts';
import { Banner, Button } from '../components/ui/screenParts';
import { useHousehold } from '../hooks/useHousehold';
import { readInvite, readInviteValues, type InviteResult } from '../services/household/invite';
import type { Problem } from '../services/household/problems';
import { parseProjectSettings, wrongFields, type ProjectSettings } from '../services/household/projectSettings';
import { setupProgress } from '../services/household/setupProgress';

type Way = { project: ProjectSettings; ownerPublicKey?: string };

const NOT_AN_INVITE: Problem = { title: 'This is not a complete invite', text: 'Ask the owner to send the link again, and open or copy all of it.' };
const NEWER: Problem = { title: 'This invite needs a newer app', text: 'Update Budgeting Ledger, then open the invite again.' };

const read = (result: InviteResult): Way | Problem =>
  result.ok ? result.invite : result.reason === 'newer' ? NEWER : NOT_AN_INVITE;

/** An invite, or the project settings from Firebase: the owner has those, and the six words. */
const readPasted = (text: string): Way | Problem => {
  const invite = readInvite(text);
  if (invite.ok || invite.reason === 'newer') return read(invite);
  const project = parseProjectSettings(text);
  return wrongFields(project).length === 0 ? { project: project as ProjectSettings } : NOT_AN_INVITE;
};

/** The way in for an invite: from its link, or pasted. */
export default function Join() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { household, setup } = useHousehold();
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [found, setFound] = useState<Way | Problem | null>(() => ('v' in params ? read(readInviteValues(params)) : null));

  const goHome = () => router.replace('/household');
  if (household?.status === 'connected') {
    return (
      <HouseholdScreen>
        <Intro title="This phone is already in a household">To join another one, leave this one first.</Intro>
        <Button label="Open my household" onPress={goHome} testID="join-open-household" />
      </HouseholdScreen>
    );
  }

  const way = found && 'project' in found ? found : null;
  const start = ({ project, ownerPublicKey }: Way) => {
    const sameAsBefore = setup?.as === 'member' && setup.project?.projectId === project.projectId && setup.ownerPublicKey === ownerPublicKey;
    if (!sameAsBefore) {
      setupProgress.start({
        as: 'member', step: 'account', project, ownerPublicKey,
        name: setup?.name ?? household?.myName ?? undefined, email: setup?.email ?? household?.myEmail ?? undefined,
      });
    }
    goHome();
  };

  return (
    <HouseholdScreen>
      <Intro step="Step 1 of 4" title="Join a household">
        {"Open the owner's invite link on this phone, or scan their code with this phone's camera."}
      </Intro>
      {found && !way && <ProblemBanner problem={found as Problem} />}
      {way ? (
        <>
          <Banner tone="good" title={`Household on project ${way.project.projectId}`} text="Only go on if you know who invited you." testID="join-project" />
          {setup?.as === 'owner' && (
            <Banner tone="warning" title="You started to set up your own household" text="Joining this one replaces that setup." testID="join-replaces" />
          )}
          <Button label="Join this household" onPress={() => start(way)} testID="join-start" />
        </>
      ) : (
        <Banner
          tone="neutral"
          title="The invite holds only the project settings"
          text="Your phone gets the household key when the owner approves you."
        />
      )}
      {pasting ? (
        <>
          <Field
            label="Invite link" value={text} onChangeText={setText} multiline autoCapitalize="none" textAlignVertical="top"
            style={{ height: 120, paddingTop: 12 }} testID="join-text"
            hint="If you are the owner, you can paste the project settings from Firebase instead."
          />
          <Button label="Continue" onPress={() => setFound(readPasted(text))} kind={way ? 'secondary' : 'primary'} testID="join-read" />
        </>
      ) : (
        <LinkButton label="Paste an invite link instead" onPress={() => setPasting(true)} testID="join-paste" />
      )}
    </HouseholdScreen>
  );
}

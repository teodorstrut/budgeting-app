import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { markNewsAsSeen } from '../../services/household/news';
import { Banner, Button } from '../ui/screenParts';
import { Intro, Lead, Line, LinkButton, ProblemBanner, Section } from './parts';

/** For the owner after the end of the household. The app has no access to the Firebase project itself. */
export function DeleteProject({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { run, working, problem } = useHouseholdFlow();
  const [copied, setCopied] = useState(false);
  useEffect(markNewsAsSeen, []);
  const link = `https://console.firebase.google.com/project/${projectId}/settings/general`;
  return (
    <>
      <Intro title="One last step: delete the Firebase project">
        {"Sharing has stopped and the shared data is deleted. The project, with everyone's sign-in accounts, is still in your Google account."}
      </Intro>
      <ProblemBanner problem={problem} />
      <Section>
        <Line number={1} title="Open the project settings" text={`Use the Google account you created it with. Check that the name is ${projectId}.`} />
        <Line number={2} title="Tap Delete project" text="It's at the bottom of the General page." />
        <Line number={3} title="Tick every box and confirm" text="Google keeps the project for 30 days, in case you change your mind." />
      </Section>
      <Banner
        tone="warning"
        title="Wait until everyone has opened the app"
        text="Their phones then learn that you ended the household. After you delete the project, they can only say it can't be found."
      />
      <Lead>These steps stay here. A new household needs a new Firebase project.</Lead>
      <Button label="Open Firebase settings" onPress={() => Linking.openURL(link)} testID="project-open" />
      <Button
        label={copied ? 'Link copied' : 'Copy link for a computer'}
        onPress={async () => {
          await Clipboard.setStringAsync(link);
          setCopied(true);
        }}
        kind="secondary"
        testID="project-copy"
      />
      <Button label="Close" onPress={() => router.back()} kind="secondary" testID="project-close" />
      <LinkButton
        label={working ? 'One moment…' : "I've deleted it, remove these steps"}
        onPress={() => run('forget', (flows) => flows.forgetHousehold())}
        testID="project-forget"
      />
    </>
  );
}

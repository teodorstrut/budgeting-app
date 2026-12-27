import React from 'react';
import { useRouter } from 'expo-router';
import { HouseholdScreen, Intro, Lead, Section } from '../../components/household/parts';
import { Banner, Button } from '../../components/ui/screenParts';

/** Somebody who is in a household and has a new phone. */
export default function NewPhone() {
  const router = useRouter();
  return (
    <HouseholdScreen title="New phone">
      <Intro title="Bring your budget to this phone">Do you have a backup file from your old phone?</Intro>
      <Section title="Yes: the best choice">
        <Lead>Everything in the file comes back and stays editable. It also knows your household. Next you sign in and get the key.</Lead>
        <Button label="Choose backup file" onPress={() => router.push('/backup')} testID="new-phone-backup" />
      </Section>
      <Section title="No">
        <Lead>{"Open the invite link or scan the owner's code, then sign in. If you are the owner, you can paste the project settings."}</Lead>
        <Button label="Continue without a backup" onPress={() => router.push('/join')} kind="secondary" testID="new-phone-join" />
      </Section>
      <Banner tone="warning" title="Without a backup" text="Your private transactions don't come back. Your shared ones do, but as read-only." />
    </HouseholdScreen>
  );
}

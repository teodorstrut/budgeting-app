import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { HouseholdScreen, Lead, SixWords } from '../../components/household/parts';
import { Banner, Button } from '../../components/ui/screenParts';
import { householdSecrets } from '../../services/household/secrets';

/** The six words. They are only on the owner's phone. */
export default function HouseholdKey() {
  const router = useRouter();
  const [words, setWords] = useState<string | null>(null);
  useEffect(() => {
    void householdSecrets.get('words').then(setWords);
  }, []);
  return (
    <HouseholdScreen title="Household key">
      <Lead>Only you, as the owner, can see these words.</Lead>
      {words && <SixWords words={words} />}
      <Banner tone="warning" title="Never send these words to anyone" text="Members don't need them. Their phones get the key when you approve them." />
      <Banner
        tone="neutral"
        title="What they are for"
        text="Getting back in on a new phone. If you lose both this phone and the words, the household must be reset."
      />
      <Button label="Hide and go back" onPress={() => router.back()} testID="key-hide" />
    </HouseholdScreen>
  );
}

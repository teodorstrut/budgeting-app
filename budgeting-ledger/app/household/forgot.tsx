import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { EmailField, HouseholdScreen, Intro, ProblemBanner } from '../../components/household/parts';
import { Banner, Button } from '../../components/ui/screenParts';
import { useHousehold } from '../../hooks/useHousehold';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';

export default function ForgotPassword() {
  const router = useRouter();
  const { setup, household } = useHousehold();
  const { run, working, problem } = useHouseholdFlow();
  const [email, setEmail] = useState(setup?.email ?? household?.myEmail ?? '');
  const [sentTo, setSentTo] = useState<string | null>(null);

  const send = () =>
    run('send', async (flows) => {
      setSentTo(null);
      await flows.sendPasswordReset(email.trim());
      setSentTo(email.trim());
    });

  return (
    <HouseholdScreen title="Reset password">
      <Intro title="Forgot your password?">{"Enter your email and we'll send you a link to choose a new one."}</Intro>
      <ProblemBanner problem={problem} />
      <EmailField value={email} onChangeText={setEmail} testID="forgot-email" />
      {sentTo && (
        <Banner
          tone="good"
          title={`Check ${sentTo}`}
          text="If there is an account for this address, we sent a link. A new password doesn't change the household key."
          testID="forgot-sent"
        />
      )}
      <Button label={sentTo ? 'Send the link again' : 'Send the link'} onPress={send} disabled={working !== null} testID="forgot-send" />
      <Button label="Back to sign in" onPress={() => router.back()} kind="secondary" testID="forgot-back" />
    </HouseholdScreen>
  );
}

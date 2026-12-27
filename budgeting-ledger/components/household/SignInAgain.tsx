import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import type { Household } from '../../database/repositories/householdRepository';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { accountProblem } from '../../services/household/problems';
import { confirmDialog } from '../../utils/confirmDialog';
import { Button } from '../ui/screenParts';
import { EmailField, Intro, Lead, LinkButton, PasswordField, ProblemBanner } from './parts';

/** "Welcome back": the phone knows its household, but nobody is signed in. */
export function SignInAgain({ household }: { household: Household }) {
  const router = useRouter();
  const { run, working, problem, setProblem } = useHouseholdFlow();
  const [email, setEmail] = useState(household.myEmail ?? '');
  const [password, setPassword] = useState('');

  const submit = () => {
    const missing = accountProblem({ email: email.trim(), password });
    if (missing) return setProblem(missing);
    return run('sign-in', (flows) => flows.signInAgain(email.trim(), password));
  };
  const forget = () =>
    confirmDialog(
      'Forget the household on this phone?',
      "Your own data stays. Your linked categories become private, and other people's transactions are removed from this phone.",
      () => void run('forget', (flows) => flows.forgetHousehold()),
      'Forget it'
    );

  return (
    <>
      <Intro title="Welcome back">{"Sign in to keep sharing with your household. Your budget on this phone isn't affected."}</Intro>
      <ProblemBanner problem={problem} />
      <EmailField value={email} onChangeText={setEmail} testID="sign-in-email" />
      <PasswordField value={password} onChangeText={setPassword} testID="sign-in-password" />
      <Button label={working ? 'One moment…' : 'Sign in'} onPress={submit} disabled={working !== null} testID="sign-in-submit" />
      <LinkButton label="Forgot your password?" onPress={() => router.push('/household/forgot')} testID="sign-in-forgot" />
      <LinkButton label="Forget the household on this phone" onPress={forget} testID="sign-in-forget" danger />
    </>
  );
}

/** Signed in, but the key on this phone is missing or wrong. */
export function NeedsKey({ household }: { household: Household }) {
  const { run, working, problem } = useHouseholdFlow();
  const isOwner = household.myRole === 'owner';
  return (
    <>
      <Intro title="This phone needs the household key">{"The key saved here doesn't open the shared data."}</Intro>
      <ProblemBanner problem={problem} />
      <Lead>{isOwner ? 'You get it back with your six words.' : 'The owner has to approve this phone once more.'}</Lead>
      <Button
        label={working ? 'One moment…' : isOwner ? 'Enter the six words' : 'Ask the owner'}
        onPress={() => run('key', (flows) => flows.getTheKey())}
        disabled={working !== null}
        testID="needs-key-get"
      />
    </>
  );
}

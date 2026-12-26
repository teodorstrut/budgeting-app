import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { accountProblem, MIN_PASSWORD } from '../../services/household/problems';
import { setupProgress, type SetupProgress } from '../../services/household/setupProgress';
import { Banner, Button } from '../ui/screenParts';
import { EmailField, Field, Intro, Lead, LinkButton, PasswordField, ProblemBanner } from './parts';

interface AccountStepProps {
  setup: SetupProgress;
  step: string;
  title: string;
  lead: string;
  children?: React.ReactNode;
}

/** "Create your account", for the owner and for somebody who joins. Also for signing in with one that exists. */
export function AccountStep({ setup, step, title, lead, children }: AccountStepProps) {
  const router = useRouter();
  const { run, working, problem, setProblem } = useHouseholdFlow();
  const [exists, setExists] = useState(false);
  const [name, setName] = useState(setup.name ?? '');
  const [email, setEmail] = useState(setup.email ?? '');
  const [password, setPassword] = useState('');

  const submit = () => {
    const account = { name: name.trim(), email: email.trim(), password };
    const missing = accountProblem(account);
    if (missing) return setProblem(missing);
    return run('account', (flows) => (exists ? flows.signIn(account) : flows.createAccount(account)));
  };

  return (
    <>
      <Intro step={step} title={exists ? 'Sign in' : title}>{exists ? 'Use the account you already have in this household.' : lead}</Intro>
      <ProblemBanner problem={problem} />
      <Field label="Your name" hint="Shown to your household next to your transactions." value={name} onChangeText={setName} maxLength={60} testID="account-name" />
      <EmailField value={email} onChangeText={setEmail} testID="account-email" />
      <PasswordField
        hint={exists ? undefined : `At least ${MIN_PASSWORD} characters. Use a password you don't use anywhere else.`}
        value={password}
        onChangeText={setPassword}
        testID="account-password"
      />
      {children}
      <Button
        label={working ? 'One moment…' : exists ? 'Sign in' : 'Create account'}
        onPress={submit}
        disabled={working !== null}
        testID="account-submit"
      />
      <LinkButton
        label={exists ? 'I need a new account' : 'I already have an account'}
        onPress={() => {
          setExists(!exists);
          setProblem(null);
        }}
        testID="account-switch"
      />
      {exists && <LinkButton label="Forgot your password?" onPress={() => router.push('/household/forgot')} testID="account-forgot" />}
    </>
  );
}

/** "Check your email". */
export function VerifyStep({ setup, step }: { setup: SetupProgress; step: string }) {
  const { run, working, problem } = useHouseholdFlow();
  const [notice, setNotice] = useState<string | null>(null);

  const check = () =>
    run('check', async (flows) => {
      setNotice(null);
      if (!(await flows.confirmEmail())) setNotice('Not confirmed yet. Open the link in the email first, then come back here.');
    });
  const sendAgain = () =>
    run('send', async (flows) => {
      setNotice(null);
      await flows.sendEmailAgain();
      setNotice('Sent. It can take a minute to arrive.');
    });

  return (
    <>
      <Intro step={step} title="Check your email">
        {`We sent a link to ${setup.email}. Open it to confirm this address, then come back here.`}
      </Intro>
      <ProblemBanner problem={problem} />
      {notice && <Banner tone="neutral" title={notice} testID="verify-notice" />}
      <Lead>{"Can't find it? Look in your spam folder."}</Lead>
      <Button label={working === 'check' ? 'Checking…' : "I've confirmed my email"} onPress={check} disabled={working !== null} testID="verify-check" />
      <Button label={working === 'send' ? 'Sending…' : 'Send the email again'} onPress={sendAgain} disabled={working !== null} kind="secondary" testID="verify-send" />
      <LinkButton label="Use a different email" onPress={() => setupProgress.update({ step: 'account' })} testID="verify-other" />
    </>
  );
}

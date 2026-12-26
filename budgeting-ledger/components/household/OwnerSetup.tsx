import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { useTheme } from '../../providers/ThemeProvider';
import { parseProjectSettings, wrongFields, type ProjectSettings } from '../../services/household/projectSettings';
import type { ProjectCheck } from '../../services/household/setupCheck';
import { setupProgress, type SetupProgress } from '../../services/household/setupProgress';
import { Banner, Button } from '../ui/screenParts';
import { ToggleButtonGroup } from '../ui/ToggleButtonGroup';
import { AccountStep, VerifyStep } from './AccountSteps';
import { InviteCard } from './InviteCard';
import { Field, Intro, Lead, Line, LinkButton, ProblemBanner, Section, SixWords, Working } from './parts';

export const SETUP_GUIDE = 'https://github.com/teodorstrut/budgeting-app/blob/main/budgeting-ledger/docs/HOUSEHOLD_SETUP.md';
const step = (number: number) => `Step ${number} of 5`;

function BeforeStep() {
  return (
    <>
      <Intro step={step(1)} title="Before you start">
        {"You'll create a free Firebase project that only your household can use. It takes about 15 minutes, once."}
      </Intro>
      <Section>
        <Line number={1} title="A Google account" text="Any personal account. No credit card needed." />
        <Line number={2} title="Create a Firebase project" text="Stay on the free Spark plan." />
        <Line number={3} title="Turn on Firestore and email sign-in" text="Pick the region closest to you. It can't be changed later." />
        <Line number={4} title="Publish the security rules" text="Paste them once. After that, you approve people inside the app." />
        <Line number={5} title="Copy your web app config" text="One block of text." />
      </Section>
      <Lead>You can stop at any time. The app remembers where you were. The free daily limits are far above what a household budget uses.</Lead>
      <Button label="Open the setup guide" onPress={() => Linking.openURL(SETUP_GUIDE)} kind="secondary" testID="setup-guide" />
      <CopyRules />
      <Button label="I've done these steps" onPress={() => setupProgress.update({ step: 'connect' })} testID="setup-before-done" />
    </>
  );
}

function CopyRules({ then }: { then?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // 10 KB of text that only this button needs.
    const { RULES_TEXT } = await import('../../services/household/rulesText');
    await Clipboard.setStringAsync(RULES_TEXT);
    setCopied(true);
    if (then) await Linking.openURL(then);
  };
  const label = then ? 'Copy rules and open Firebase' : copied ? 'Security rules copied' : 'Copy the security rules';
  return <Button label={label} onPress={copy} kind="secondary" testID="setup-copy-rules" />;
}

const FIELD_NAMES: Record<keyof ProjectSettings, string> = { projectId: 'Project ID', apiKey: 'API key', appId: 'App ID' };
const FIELDS = Object.keys(FIELD_NAMES) as (keyof ProjectSettings)[];

/** After a change in Firebase the rules need up to a few minutes, so the app goes on looking by itself. */
const LOOK_AGAIN_MS = 10_000;
const LOOK_AGAIN_TIMES = 18;

function ConnectStep({ setup }: { setup: SetupProgress }) {
  const { theme } = useTheme();
  const { run, working, problem, setProblem } = useHouseholdFlow();
  const [way, setWay] = useState<'paste' | 'fields'>('paste');
  const [text, setText] = useState('');
  const [settings, setSettings] = useState<Partial<ProjectSettings>>(setup.project ?? {});
  const [check, setCheck] = useState<ProjectCheck | null>(null);
  const [looks, setLooks] = useState(0);

  const look = (project: ProjectSettings) =>
    run('check', async (flows) => {
      const found = await flows.checkProject(project);
      if (Object.values(found).every((answer) => answer === 'ok')) setupProgress.update({ step: 'account' });
      else setCheck(found);
    });

  const start = () => {
    const values = way === 'paste' ? { ...parseProjectSettings(text) } : settings;
    const wrong = wrongFields(values);
    if (wrong.length > 0) {
      const names = wrong.map((field) => FIELD_NAMES[field]).join(', ');
      return setProblem({ title: `Missing or not right: ${names}`, text: 'Copy the whole block from Firebase: Project settings, General, Your apps.' });
    }
    const project = values as ProjectSettings;
    setSettings(project);
    setupProgress.update({ project });
    setLooks(0);
    return look(project);
  };

  const onlyRulesMissing = check?.rules === 'missing' && check.signIn === 'ok';
  useEffect(() => {
    if (!onlyRulesMissing || working || looks >= LOOK_AGAIN_TIMES) return undefined;
    const timer = setTimeout(() => {
      setLooks(looks + 1);
      void look(settings as ProjectSettings);
    }, LOOK_AGAIN_MS);
    return () => clearTimeout(timer);
  });

  if (check) {
    return (
      <CheckResult
        check={check}
        projectId={settings.projectId as string}
        working={working !== null}
        problem={<ProblemBanner problem={problem} />}
        onAgain={() => look(settings as ProjectSettings)}
        onChange={() => {
          setCheck(null);
          setWay('fields');
        }}
      />
    );
  }
  return (
    <>
      <Intro step={step(2)} title="Connect your project">Paste the config block from Firebase, or fill in the fields one by one.</Intro>
      <ProblemBanner problem={problem} />
      <ToggleButtonGroup
        options={[{ label: 'Paste config', value: 'paste' }, { label: 'Fill in fields', value: 'fields' }]}
        selected={way}
        onSelect={(next: 'paste' | 'fields') => {
          // What was pasted shows up in the fields.
          setSettings({ ...settings, ...parseProjectSettings(text) });
          setWay(next);
        }}
        activeColor={theme.colors.primary}
        activeTextColor={theme.colors.onPrimary}
        inactiveTextColor={theme.colors.onSurfaceVariant}
        borderColor={theme.colors.outline}
        testIDPrefix="connect-way"
      />
      {way === 'paste' ? (
        <Field
          label="Web app config" value={text} onChangeText={setText} multiline autoCapitalize="none" textAlignVertical="top"
          style={{ height: 160, paddingTop: 12 }} testID="connect-config"
          hint="The API key isn't a secret. Your security rules decide who gets in."
        />
      ) : (
        FIELDS.map((field) => (
          <Field
            key={field} label={FIELD_NAMES[field]} value={settings[field] ?? ''} autoCapitalize="none" testID={`connect-${field}`}
            onChangeText={(value) => setSettings({ ...settings, [field]: value.trim() })}
          />
        ))
      )}
      <Banner tone="neutral" title="Next, the app checks four things" text="The project, email sign-in, the database and the security rules. If one is missing, you see how to fix it." />
      <Button label={working ? 'Checking your project…' : 'Check my project'} onPress={start} disabled={working !== null} testID="connect-check" />
    </>
  );
}

interface CheckResultProps {
  check: ProjectCheck;
  projectId: string;
  working: boolean;
  problem: React.ReactNode;
  onAgain: () => void;
  onChange: () => void;
}

function CheckResult({ check, projectId, working, problem, onAgain, onChange }: CheckResultProps) {
  const console = `https://console.firebase.google.com/project/${projectId}`;
  const open = (page: string) => () => Linking.openURL(`${console}/${page}`);
  const later = { state: 'open' as const, text: 'Checked after the rest is fixed.' };
  return (
    <>
      <Intro step={step(2)} title="Something is missing">Fix it in Firebase, then come back and check again.</Intro>
      {problem}
      <Section>
        {check.project === 'ok' ? (
          <Line state="done" title="Project found" text={projectId} />
        ) : (
          <Line state="missing" title="The API key is not right" text="Copy the web app config again and change the project settings." testID="check-key" />
        )}
        {check.signIn === 'ok' && <Line state="done" title="Email sign-in is on" />}
        {check.signIn === 'unknown' && <Line title="Email sign-in" {...later} />}
        {check.signIn === 'off' && (
          <Line state="missing" title="Email sign-in is off" text="Open Authentication, choose Email/Password and turn it on." testID="check-sign-in">
            <Button label="Open sign-in settings" onPress={open('authentication/providers')} kind="secondary" testID="check-open-sign-in" />
          </Line>
        )}
        {check.database === 'ok' && <Line state="done" title="Database is ready" text="Cloud Firestore" />}
        {check.database === 'unknown' && <Line title="Database" {...later} />}
        {check.database === 'missing' && (
          <Line state="missing" title="No database found" text="Create it under Firestore Database, in production mode. If it exists, the project ID may be wrong." testID="check-database">
            <Button label="Open the database page" onPress={open('firestore')} kind="secondary" testID="check-open-database" />
          </Line>
        )}
        {check.rules === 'ok' && <Line state="done" title="Security rules are published" />}
        {check.rules === 'unknown' && <Line title="Security rules" {...later} />}
        {check.rules === 'missing' && (
          <Line state="missing" title="Security rules aren't published" text="Copy the rules, paste them in Firebase and tap Publish. It can take a few minutes until they work. The app keeps looking." testID="check-rules">
            <CopyRules then={`${console}/firestore/rules`} />
          </Line>
        )}
        {check.rules === 'open' && (
          <Line state="missing" title="Your database is open to everyone" text="Replace the rules with the ones from this app and tap Publish." testID="check-open">
            <CopyRules then={`${console}/firestore/rules`} />
          </Line>
        )}
      </Section>
      <Lead>You can close the app. Your place is saved.</Lead>
      <Button label={working ? 'Checking…' : 'Check again'} onPress={onAgain} disabled={working} testID="check-again" />
      <Button label="Change the project settings" onPress={onChange} disabled={working} kind="secondary" testID="check-change" />
    </>
  );
}

function KeyStep() {
  const { run, problem } = useHouseholdFlow();
  const [words, setWords] = useState<string | null>(null);
  const create = () => run('create', async (flows) => setWords(await flows.createHousehold()));
  useEffect(() => {
    void create();
    // Once, when the step opens. After a failure the person starts it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (problem) {
    const taken = problem.title === 'The household refused this';
    return (
      <>
        <Intro step={step(4)} title="Save your household key" />
        <ProblemBanner
          problem={taken ? { title: 'This project already has a household', text: 'Ask its owner for an invite. For a new household, create a new Firebase project.' } : problem}
        />
        <Button label="Try again" onPress={create} testID="key-retry" />
      </>
    );
  }
  if (!words) return <Working text="Making your household key… This takes a few seconds." />;
  return (
    <>
      <Intro step={step(4)} title="Save your household key">
        Your data is encrypted with this key before it leaves your phone. Without it, nobody can read the shared copy, including you on a new phone.
      </Intro>
      <SixWords words={words} />
      <Banner
        tone="warning"
        title="Keep these words somewhere safe"
        text="If you lose this phone and the six words, the household must be reset. Only you have these words. The data on each phone stays safe."
      />
      <Button label="I've saved the words" onPress={() => setupProgress.update({ step: 'invite' })} testID="key-continue" />
    </>
  );
}

function InviteStep({ onFinished }: { onFinished: () => void }) {
  return (
    <>
      <Intro step={step(5)} title="Invite your household">
        {"Send the link in any app, or let the person scan this code with their phone's camera."}
      </Intro>
      <InviteCard />
      <Button
        label="Finish"
        onPress={() => {
          setupProgress.clear();
          onFinished();
        }}
        testID="invite-continue"
      />
    </>
  );
}

/** The setup of the owner, at the step where they are. */
export function OwnerSetup({ setup, onFinished }: { setup: SetupProgress; onFinished: () => void }) {
  if (setup.step === 'connect') return <ConnectStep setup={setup} />;
  if (setup.step === 'account') {
    return (
      <AccountStep
        setup={setup}
        step={step(3)}
        title="Create your owner account"
        lead="You'll sign in with this on every phone. Use an email you can receive mail at, in case you forget the password."
      >
        <Banner tone="neutral" title="You are the owner" text="You decide who can join. Each person sends a request from their phone, and you approve it in the app." />
      </AccountStep>
    );
  }
  if (setup.step === 'verify') return <VerifyStep setup={setup} step={step(3)} />;
  if (setup.step === 'key') return <KeyStep />;
  if (setup.step === 'invite') return <InviteStep onFinished={onFinished} />;
  return <BeforeStep />;
}

const STEPS = ['Create the Firebase project', 'Connect the project', 'Create your owner account', 'Save the household key', 'Invite your household'];
const NUMBER: Partial<Record<SetupProgress['step'], number>> = { before: 1, connect: 2, account: 3, verify: 3, key: 4, invite: 5 };

/** "Continue where you left off". */
export function ContinueSetup({ setup, onContinue }: { setup: SetupProgress; onContinue: () => void }) {
  const { run, working, problem } = useHouseholdFlow();
  const current = NUMBER[setup.step] ?? 1;
  return (
    <>
      <Intro title="Continue where you left off">{"Your setup isn't finished. Nothing you did is lost."}</Intro>
      <ProblemBanner problem={problem} />
      <Section>
        {STEPS.map((title, index) => {
          const number = index + 1;
          const state = number < current ? 'done' : 'open';
          return (
            <Line key={title} number={number} state={state} title={title} text={number === current ? 'This is where you stopped' : undefined} testID={`setup-step-${number}-${state}`} />
          );
        })}
      </Section>
      <Lead>Your budget on this phone works as usual in the meantime.</Lead>
      <Button label={`Continue with step ${current}`} onPress={onContinue} testID="setup-continue" />
      {/* From step 4 on there may be a household, and the way back is to end it. */}
      {current < 4 && (
        <LinkButton label={working ? 'One moment…' : 'Start over'} onPress={() => run('start-over', (flows) => flows.startOver())} testID="setup-start-over" />
      )}
    </>
  );
}

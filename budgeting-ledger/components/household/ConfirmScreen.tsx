import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useHouseholdFlow, type HouseholdFlows } from '../../hooks/useHouseholdFlow';
import { Banner, Button } from '../ui/screenParts';
import { Field, HouseholdScreen, Intro, Line, PasswordField, ProblemBanner, Section } from './parts';

export interface ConfirmScreenProps {
  title: string;
  lead?: string;
  sections: { title: string; lines: string[] }[];
  /** What the person should know as well. */
  note?: { title: string; text: string };
  keepLabel: string;
  confirmLabel: string;
  /** A second page, for what cannot be undone: type this word, or the password. */
  last?: { title: string; text: string; type: string | 'password'; confirmLabel: string };
  /** `typed` is the password, if one was asked for. */
  onConfirm: (flows: HouseholdFlows, typed: string) => Promise<void>;
  children?: React.ReactNode;
}

/** Says what an action changes and asks before doing it. Every household action that takes something away uses it. */
export function ConfirmScreen({ title, lead, sections, note, keepLabel, confirmLabel, last, onConfirm, children }: ConfirmScreenProps) {
  const router = useRouter();
  const { run, working, problem, setProblem } = useHouseholdFlow();
  const [isLast, setIsLast] = useState(false);
  const [typed, setTyped] = useState('');
  const keep = () => router.back();

  const confirm = () => run('confirm', (flows) => onConfirm(flows, typed));
  if (isLast && last) {
    const needsPassword = last.type === 'password';
    const submit = () => {
      const ready = needsPassword ? typed.length > 0 : typed.trim().toUpperCase() === last.type;
      return ready ? confirm() : setProblem({ title: needsPassword ? 'Enter your password' : `Type ${last.type} to confirm`, text: 'Nothing has changed yet.' });
    };
    return (
      <HouseholdScreen onBack={() => setIsLast(false)}>
        <Intro title={last.title}>{last.text}</Intro>
        <ProblemBanner problem={problem} />
        {needsPassword ? (
          <PasswordField value={typed} onChangeText={setTyped} testID="confirm-typed" />
        ) : (
          <Field label={`Type ${last.type} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" testID="confirm-typed" />
        )}
        <Button label={working ? 'One moment… Keep the app open' : last.confirmLabel} onPress={submit} disabled={working !== null} kind="danger" testID="confirm-last" />
        <Button label="Cancel" onPress={keep} disabled={working !== null} kind="secondary" testID="confirm-cancel" />
      </HouseholdScreen>
    );
  }
  return (
    <HouseholdScreen>
      <Intro title={title}>{lead}</Intro>
      <ProblemBanner problem={problem} />
      {sections.map((section) => (
        <Section key={section.title} title={section.title}>
          {section.lines.map((line) => <Line key={line} title={line} />)}
        </Section>
      ))}
      {note && <Banner tone="warning" title={note.title} text={note.text} />}
      <Button label={keepLabel} onPress={keep} disabled={working !== null} testID="confirm-keep" />
      <Button
        label={working ? 'One moment…' : confirmLabel}
        onPress={last ? () => setIsLast(true) : confirm}
        disabled={working !== null}
        kind="danger"
        testID="confirm-go"
      />
      {children}
    </HouseholdScreen>
  );
}

import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';
import { Button } from '../ui/screenParts';
import { Field, Intro, Lead, LinkButton, ProblemBanner } from './parts';

const NUMBERS = [0, 1, 2, 3, 4, 5];
const split = (text: string) => text.toLowerCase().split(/[\s,.]+/).filter(Boolean);

/** The owner on a phone without the key types the six words. */
export function WordsStep({ onUnlocked }: { onUnlocked: () => void }) {
  const router = useRouter();
  const { run, working, problem, setProblem } = useHouseholdFlow();
  const [words, setWords] = useState<string[]>(NUMBERS.map(() => ''));

  // All six can be pasted into one field.
  const change = (index: number, text: string) => {
    const typed = split(text);
    setWords(typed.length > 1 ? NUMBERS.map((i) => (i >= index ? typed[i - index] : words[i]) ?? '') : words.map((word, i) => (i === index ? text.trim() : word)));
  };
  const unlock = () => {
    const all = words.flatMap(split);
    if (all.length !== NUMBERS.length) return setProblem({ title: 'Type all six words', text: 'One word in each field.' });
    return run('unlock', async (flows) => {
      if (await flows.unlockWithWords(all.join(' '))) onUnlocked();
      else setProblem({ title: 'These are not the words of this household', text: 'Check the spelling and the order.' });
    });
  };

  return (
    <>
      <Intro title="Enter your household key">{"You're signed in as the owner, but this phone doesn't have the key yet. Type your six words."}</Intro>
      <ProblemBanner problem={problem} />
      {NUMBERS.map((index) => (
        <Field key={index} label={`Word ${index + 1}`} value={words[index]} onChangeText={(text) => change(index, text)} autoCapitalize="none" testID={`word-${index + 1}`} />
      ))}
      <Lead>{'Still have your old phone? Open Household cloud, "Show key" there. Then use only this phone from now on, and reset the app on the old one.'}</Lead>
      <Lead>Lost both? Then the household must be reset. Everyone keeps their own transactions.</Lead>
      <Button label={working ? 'Checking the words…' : 'Unlock shared budget'} onPress={unlock} disabled={working !== null} testID="words-unlock" />
      <LinkButton label="I lost the six words" onPress={() => router.push('/household/reset')} testID="words-lost" danger />
    </>
  );
}

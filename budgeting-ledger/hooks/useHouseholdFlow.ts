import { useRef, useState } from 'react';
import { problemMessage, type Problem } from '../services/household/problems';

export type HouseholdFlows = typeof import('../services/household/flows');

/**
 * Runs a household action from a screen: one at a time, with the libraries loaded only now, and a failure in
 * plain words. `working` is the name of the action that is running.
 */
export const useHouseholdFlow = () => {
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  // State arrives a render later; a fast second tap must already find this set.
  const isBusy = useRef(false);

  const run = async (name: string, work: (flows: HouseholdFlows) => Promise<void>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    setWorking(name);
    setProblem(null);
    try {
      await work(await import('../services/household/flows'));
    } catch (error) {
      setProblem(problemMessage(error));
    } finally {
      isBusy.current = false;
      setWorking(null);
    }
  };

  return { run, working, problem, setProblem };
};

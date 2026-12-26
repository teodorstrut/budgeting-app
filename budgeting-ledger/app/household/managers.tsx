import React from 'react';
import { Switch } from 'react-native';
import { nameOf } from '../../components/household/HouseholdView';
import { HouseholdScreen, Lead, Line, ProblemBanner, Section } from '../../components/household/parts';
import { useHousehold } from '../../hooks/useHousehold';
import { useHouseholdFlow } from '../../hooks/useHouseholdFlow';

export default function Managers() {
  const { members } = useHousehold();
  const { run, working, problem } = useHouseholdFlow();
  const others = members.filter((member) => member.status === 'active' && member.role !== 'owner');
  return (
    <HouseholdScreen title="Manager rights">
      <Lead>{"Choose who can manage the household's categories and budgets. Only you can change this."}</Lead>
      <ProblemBanner problem={problem} />
      <Section>
        {others.map((member) => (
          <Line key={member.uid} title={nameOf(member)} text="Can manage categories and budgets">
            <Switch
              value={member.role === 'manager'}
              disabled={working !== null}
              accessibilityLabel={`${nameOf(member)} can manage categories and budgets`}
              onValueChange={(isManager) =>
                run('role', async (flows) => {
                  await flows.setRole(member.uid, isManager ? 'manager' : 'member');
                  await flows.lookAtHousehold();
                })
              }
              testID={`manager-${member.uid}`}
            />
          </Line>
        ))}
      </Section>
      <Lead>Their phones learn about it the next time they open the app.</Lead>
    </HouseholdScreen>
  );
}

import React from 'react';
import { useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';
import { nameOf } from '../../components/household/HouseholdView';
import { useHousehold } from '../../hooks/useHousehold';

export default function EndHousehold() {
  const router = useRouter();
  const { members } = useHousehold();
  const names = members.filter((member) => member.status === 'active').map(nameOf);
  return (
    <ConfirmScreen
      title="End the household"
      lead="This stops sharing for everyone. Only you, as the owner, can do it."
      sections={[
        {
          title: 'Deleted for good',
          lines: ['Everything shared in the cloud: transactions, categories and budgets', "Everyone's access, and the household key"],
        },
        {
          title: 'What everyone keeps',
          lines: ['Their own transactions, on their own phone', 'Their linked categories, now private, with the last name and budget'],
        },
      ]}
      note={{ title: 'One step is outside the app', text: 'Your Firebase project stays until you delete it yourself. We show you how right after this.' }}
      keepLabel="Keep the household"
      confirmLabel="Continue"
      last={{
        title: names.length > 1 ? `End it for all ${names.length} people?` : 'End the household?',
        text: `This can't be undone. Sharing stops for ${names.join(', ')}, and everything in the cloud is deleted.`,
        type: 'END',
        confirmLabel: 'End the household',
      }}
      onConfirm={async (flows) => {
        await flows.endHousehold();
        router.back();
      }}
    />
  );
}

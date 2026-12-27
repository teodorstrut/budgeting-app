import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';
import { nameOf } from '../../components/household/HouseholdView';
import { useHousehold } from '../../hooks/useHousehold';

export default function RemoveMember() {
  const router = useRouter();
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { members } = useHousehold();
  const member = members.find((m) => m.uid === uid);
  if (!member) return null;
  const name = nameOf(member);
  return (
    <ConfirmScreen
      title={`Remove ${name}?`}
      sections={[{
        title: 'What changes',
        lines: [
          `${name} can't see or change anything in the household any more.`,
          `${name} keeps their own transactions. Everyone else's are removed from ${name}'s phone the next time it opens the app.`,
          `What ${name} shared stays in the household, so past months stay right. You can delete it afterwards.`,
          `To come back, ${name} sends a new request and you approve it.`,
        ],
      }]}
      note={{ title: `${name} will only see this the next time they open the app`, text: 'You may want to tell them yourself.' }}
      keepLabel={`Keep ${name}`}
      confirmLabel={`Remove ${name}`}
      onConfirm={async (flows) => {
        await flows.removeMember(uid);
        router.back();
      }}
    />
  );
}

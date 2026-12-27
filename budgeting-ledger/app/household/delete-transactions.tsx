import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';
import { nameOf } from '../../components/household/HouseholdView';
import { useHousehold } from '../../hooks/useHousehold';

export default function DeleteSharedTransactions() {
  const router = useRouter();
  const { uid, count } = useLocalSearchParams<{ uid: string; count: string }>();
  const { members } = useHousehold();
  const member = members.find((m) => m.uid === uid);
  if (!member) return null;
  const name = nameOf(member);
  return (
    <ConfirmScreen
      title={`Delete ${name}'s shared transactions?`}
      sections={[{
        title: "This can't be undone",
        lines: [
          `${count} transactions are deleted from the household cloud.`,
          "They disappear from everyone's phone at the next sync, and household totals for those months change.",
          `${name} keeps their own copy on their phone.`,
        ],
      }]}
      keepLabel="Keep them"
      confirmLabel={`Delete ${name}'s transactions`}
      onConfirm={async (flows) => {
        await flows.deleteTransactionsOf(uid);
        router.back();
      }}
    />
  );
}

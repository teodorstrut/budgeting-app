import React from 'react';
import { useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';
import { LinkButton } from '../../components/household/parts';

export default function LeaveHousehold() {
  const router = useRouter();
  return (
    <ConfirmScreen
      title="Leave this household?"
      sections={[{
        title: 'What changes',
        lines: [
          'Your own transactions stay on this phone.',
          'Your linked categories become private.',
          "Other people's transactions are removed from this phone.",
          'What you shared stays in the household with your name, so past months stay right for everyone.',
          'To come back, you send a new request and the owner approves it.',
        ],
      }]}
      note={{ title: 'Want your shared transactions deleted too?', text: 'Choose "Delete my account instead".' }}
      keepLabel="Stay in the household"
      confirmLabel="Leave household"
      onConfirm={async (flows) => {
        await flows.leaveHousehold();
        router.back();
      }}
    >
      <LinkButton label="Delete my account instead" onPress={() => router.replace('/household/delete-account')} testID="leave-delete-account" danger />
    </ConfirmScreen>
  );
}

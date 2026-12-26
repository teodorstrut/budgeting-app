import React from 'react';
import { useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';

export default function ResetKey() {
  const router = useRouter();
  return (
    <ConfirmScreen
      title="Reset the household key?"
      lead="Only do this if the key is lost. It deletes everything shared in the cloud."
      sections={[{
        title: 'What you lose',
        lines: [
          'All shared transactions in the cloud are deleted.',
          'Every household category becomes private on each phone. You set them up again.',
          'Everyone must ask to join again, with a new invite.',
          "Anything that exists only in the cloud, like a lost phone's transactions, is gone for good.",
        ],
      }]}
      note={{ title: 'Transactions on each phone stay there', text: 'They are shared again once people link their categories.' }}
      keepLabel="Cancel, keep my key"
      confirmLabel="I understand, continue"
      last={{
        title: 'Are you absolutely sure?',
        text: "This can't be undone. Everything shared in the cloud will be deleted and a new key will be created.",
        type: 'RESET',
        confirmLabel: 'Delete shared data and reset key',
      }}
      onConfirm={async (flows) => {
        await flows.resetKey();
        // On to the new words, and from there to the new invite.
        router.replace('/household/setup');
      }}
    />
  );
}

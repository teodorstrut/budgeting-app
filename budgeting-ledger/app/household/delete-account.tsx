import React from 'react';
import { useRouter } from 'expo-router';
import { ConfirmScreen } from '../../components/household/ConfirmScreen';

export default function DeleteAccount() {
  const router = useRouter();
  return (
    <ConfirmScreen
      title="Delete my account"
      lead="This does more than leaving. It also deletes your sign-in and what you shared."
      sections={[
        {
          title: 'Deleted for good',
          lines: ['Your account and password', 'Your name and email in the household', 'The transactions you shared, from the household cloud'],
        },
        {
          title: 'Not deleted',
          lines: [
            'Your own transactions, categories and budgets on this phone',
            "Copies already on other people's phones. They stay without your name or email, so past totals stay right",
          ],
        },
      ]}
      note={{ title: 'Your notes stay in those copies', text: "A note can mention a name or something personal, and the app can't change it on other people's phones." }}
      keepLabel="Keep my account"
      confirmLabel="Continue"
      last={{
        title: 'Delete your account?',
        text: "This can't be undone. You leave the household, and what you shared is deleted from the cloud. Enter your password to confirm.",
        type: 'password',
        confirmLabel: 'Delete my account',
      }}
      onConfirm={async (flows, password) => {
        await flows.deleteAccount(password);
        router.back();
      }}
    />
  );
}

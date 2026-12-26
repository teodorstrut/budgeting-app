import React from 'react';
import { useRouter } from 'expo-router';
import { OwnerSetup } from '../../components/household/OwnerSetup';
import { HouseholdScreen } from '../../components/household/parts';
import { useHousehold } from '../../hooks/useHousehold';

export default function HouseholdSetup() {
  const router = useRouter();
  const { setup } = useHousehold();
  return (
    <HouseholdScreen title="Set up a household">
      {setup && <OwnerSetup setup={setup} onFinished={() => router.back()} />}
    </HouseholdScreen>
  );
}

import React from 'react';
import { InviteCard } from '../../components/household/InviteCard';
import { HouseholdScreen, Intro } from '../../components/household/parts';

export default function Invite() {
  return (
    <HouseholdScreen title="Invite someone">
      <Intro title="Invite someone">{"Send the link in any app, or let the person scan this code with their phone's camera."}</Intro>
      <InviteCard />
    </HouseholdScreen>
  );
}

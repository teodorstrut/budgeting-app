import React from 'react';
import { Share } from 'react-native';
import { useHousehold } from '../../hooks/useHousehold';
import { makeInvite } from '../../services/household/invite';
import { Banner, Button } from '../ui/screenParts';
import { Section } from './parts';
import { QrCode } from './QrCode';

/** The invite of this phone's household: the code to scan and the link to send. */
export function InviteCard() {
  const { household } = useHousehold();
  if (!household?.ownerPublicKey) return null;
  const link = makeInvite({ project: household, ownerPublicKey: household.ownerPublicKey });
  return (
    <>
      <Section>
        <QrCode value={link} size={260} label="Invite code to scan with a phone's camera" />
      </Section>
      <Banner
        tone="neutral"
        title="Nothing secret is inside"
        text="It holds your project settings, not the household key. Anyone with it can ask to join, but only people you approve get in."
      />
      <Button
        label="Share invite link"
        onPress={() => Share.share({ message: `Join my household in Budgeting Ledger: ${link}` })}
        kind="secondary"
        testID="invite-share"
      />
    </>
  );
}

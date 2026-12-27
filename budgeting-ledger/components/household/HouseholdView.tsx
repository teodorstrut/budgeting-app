import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import type { HouseholdMember } from '../../database/repositories/householdMemberRepository';
import type { Household } from '../../database/repositories/householdRepository';
import { useHouseholdFlow, type HouseholdFlows } from '../../hooks/useHouseholdFlow';
import type { JoinRequest } from '../../services/household/householdActions';
import type { HouseholdNews } from '../../services/household/lookFlow';
import { formatRelativeDate } from '../../utils/formatting';
import { Button } from '../ui/screenParts';
import { CheckCode, Intro, Lead, Line, LinkButton, ProblemBanner, Section } from './parts';

const ROLES = { owner: 'Owner', manager: 'Manager', member: 'Member' };
const ENDINGS = { left: 'Left', removed: 'Removed', deleted: 'Deleted their account', active: '' };

/** People who deleted their account have no name any more. */
export const nameOf = (member: Pick<HouseholdMember, 'displayName'>): string => member.displayName ?? 'Former member';

interface RequestCardProps {
  request: JoinRequest;
  isMember: boolean;
  /** The action that is running now. */
  working: string | null;
  onApprove: () => void;
  onDecline: () => void;
}

function RequestCard({ request, isMember, working, onApprove, onDecline }: RequestCardProps) {
  const [code, setCode] = useState('Calculating…');
  useEffect(() => {
    let isShown = true;
    void import('../../services/household/flows')
      .then((flows) => flows.codeOfRequest(request))
      .then((digits) => isShown && setCode(digits));
    return () => {
      isShown = false;
    };
  }, [request]);
  const { displayName: name, email, createdAt, uid } = request;
  return (
    <Section>
      <Line title={name} text={`${email}\n${isMember ? 'New phone, asked' : 'Asked to join'} ${formatRelativeDate(createdAt)}`} testID={`request-${uid}`} />
      <CheckCode code={code} text={`Ask ${name} to read theirs to you. Both must match.`} />
      <View style={styles.buttons}>
        <Button label={working === `approve ${uid}` ? 'Approving…' : 'Approve'} onPress={onApprove} disabled={working !== null} testID={`approve-${uid}`} />
        <Button label="Decline" onPress={onDecline} disabled={working !== null} kind="secondary" testID={`decline-${uid}`} />
      </View>
    </Section>
  );
}

/** The household of this phone: people, and for the owner everything that only the owner may do. */
export function HouseholdView({ household, members }: { household: Household; members: HouseholdMember[] }) {
  const router = useRouter();
  const { run, working, problem } = useHouseholdFlow();
  const [news, setNews] = useState<HouseholdNews>({ requests: [], shared: {} });
  const isOwner = household.myRole === 'owner';

  const look = () => run('look', async (flows) => setNews(await flows.lookAtHousehold()));
  // On every return to this screen: another one may have changed something.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => void look(), []));
  const act = (name: string, work: (flows: HouseholdFlows) => Promise<void>) =>
    run(name, async (flows) => {
      await work(flows);
      setNews(await flows.lookAtHousehold());
    });

  const active = members.filter((member) => member.status === 'active');
  const former = members.filter((member) => member.status !== 'active');
  const open = (page: 'key' | 'managers' | 'invite' | 'reset' | 'end' | 'leave' | 'delete-account') => () => router.push(`/household/${page}`);

  return (
    <>
      <Intro title="Household" />
      <ProblemBanner problem={problem} />
      {news.requests.length > 0 && <Lead>{`Join requests: ${news.requests.length}`}</Lead>}
      {news.requests.map((request) => (
        <RequestCard
          key={request.uid + request.publicKey}
          request={request}
          isMember={active.some((member) => member.uid === request.uid)}
          working={working}
          onApprove={() => act(`approve ${request.uid}`, (flows) => flows.approve(request))}
          onDecline={() => act('decline', (flows) => flows.decline(request.uid))}
        />
      ))}

      <Section title="Members">
        {active.map((member) => (
          <Line
            key={member.uid}
            title={nameOf(member)}
            text={[member.uid === household.myUid && 'You', ROLES[member.role]].filter(Boolean).join(' · ')}
            testID={`member-${member.uid}`}
          >
            {isOwner && member.role !== 'owner' && (
              <LinkButton
                label={`Remove ${nameOf(member)}`}
                onPress={() => router.push({ pathname: '/household/remove', params: { uid: member.uid } })}
                testID={`remove-${member.uid}`}
                danger
              />
            )}
          </Line>
        ))}
      </Section>

      {former.length > 0 && (
        <Section title="No longer in the household">
          {former.map((member) => {
            const count = news.shared[member.uid] ?? 0;
            return (
              <Line
                key={member.uid}
                title={nameOf(member)}
                text={[
                  `${ENDINGS[member.status]}${member.updatedAt ? ` ${formatRelativeDate(member.updatedAt)}` : ''}`,
                  count > 0 && `${count} shared transactions are still in the household, so past months stay right for everyone.`,
                ].filter(Boolean).join('\n')}
                testID={`former-${member.uid}`}
              >
                {count > 0 && (
                  <LinkButton
                    label={`Delete ${nameOf(member)}'s shared transactions`}
                    onPress={() => router.push({ pathname: '/household/delete-transactions', params: { uid: member.uid, count } })}
                    testID={`delete-shared-${member.uid}`}
                    danger
                  />
                )}
              </Line>
            );
          })}
        </Section>
      )}

      {isOwner ? (
        <>
          <Button label="Invite someone" onPress={open('invite')} testID="household-invite" />
          {active.length > 1 && <Button label="Manager rights" onPress={open('managers')} kind="secondary" testID="household-managers" />}
          <Button label="Show key" onPress={open('key')} kind="secondary" testID="household-key" />
          <Button label="Reset key" onPress={open('reset')} kind="danger" testID="household-reset" />
          <Button label="End household" onPress={open('end')} kind="danger" testID="household-end" />
        </>
      ) : (
        <>
          <Lead>Only the owner can approve or remove people. The owner and managers look after the categories and budgets.</Lead>
          <Button label="Leave household" onPress={open('leave')} kind="danger" testID="household-leave" />
          <LinkButton label="Delete my account" onPress={open('delete-account')} testID="household-delete-account" danger />
        </>
      )}
      <LinkButton label={working === 'look' ? 'Looking…' : 'Look again'} onPress={look} testID="household-look" />
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 10, marginTop: 12 },
});

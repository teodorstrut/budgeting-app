import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useHousehold } from '../../hooks/useHousehold';
import { householdNotice } from '../../services/household/notices';
import { Banner } from '../ui/screenParts';
import { LinkButton } from './parts';

/** On Ledger, History, Reports and Budget, only when the household needs the person. */
export function HouseholdBanner() {
  const router = useRouter();
  const notice = householdNotice(useHousehold());
  if (!notice) return null;
  return (
    <View style={styles.box}>
      <Banner tone="warning" title={notice.title} text={notice.text} testID="household-banner" />
      <LinkButton label={notice.button} onPress={() => router.push('/household')} testID="household-banner-button" />
    </View>
  );
}

const styles = StyleSheet.create({ box: { marginBottom: 8 } });

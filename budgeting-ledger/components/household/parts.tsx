import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, type TextInputProps } from 'react-native';
import { FontAwesome } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../providers/ThemeProvider';
import type { Problem } from '../../services/household/problems';
import { Header } from '../layout/Header';
import { AppInputLabel } from '../ui/AppInputLabel';
import { AppTextInput } from '../ui/AppTextInput';
import { Card } from '../ui/Card';
import { Banner, Button, ERROR_COLOR, type IconName } from '../ui/screenParts';

/** What the household screens are made of. */

interface HouseholdScreenProps {
  title?: string;
  onBack?: () => void;
  /** Drawn over the screen, for example a sheet. */
  overlay?: React.ReactNode;
  children: React.ReactNode;
}

export function HouseholdScreen({ title = 'Household cloud', onBack, overlay, children }: HouseholdScreenProps) {
  const { colors: c } = useTheme().theme;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.fill, { backgroundColor: c.surface }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
          <Header title={title} titleStyle={styles.headerTitle} showBackButton onBackPress={onBack ?? (() => router.back())} />
          <View style={styles.content}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
      {overlay}
    </View>
  );
}

export function Intro({ step, title, children }: { step?: string; title: string; children?: React.ReactNode }) {
  const { colors: c } = useTheme().theme;
  return (
    <View style={styles.intro}>
      {step && <Text style={[styles.step, { color: c.primary }]}>{step}</Text>}
      <Text style={[styles.title, { color: c.onSurface }]} accessibilityRole="header">{title}</Text>
      {children && <Lead>{children}</Lead>}
    </View>
  );
}

export function Lead({ children }: { children: React.ReactNode }) {
  const { colors: c } = useTheme().theme;
  return <Text style={[styles.lead, { color: c.onSurfaceVariant }]}>{children}</Text>;
}

export function ProblemBanner({ problem }: { problem: Problem | null }) {
  return problem && <Banner tone="error" title={problem.title} text={problem.text} detail={problem.detail} testID="household-problem" />;
}

export function Working({ text }: { text: string }) {
  const { colors: c } = useTheme().theme;
  return (
    <View style={styles.working} testID="household-working">
      <ActivityIndicator size="large" color={c.primary} />
      <Lead>{text}</Lead>
    </View>
  );
}

interface FieldProps extends TextInputProps {
  label: string;
  hint?: string;
  testID: string;
}

export function Field({ label, hint, ...input }: FieldProps) {
  const { colors: c } = useTheme().theme;
  return (
    <View>
      <AppInputLabel>{label}</AppInputLabel>
      <AppTextInput accessibilityLabel={label} autoCorrect={false} {...input} />
      {hint && <Text style={[styles.small, styles.hint, { color: c.onSurfaceVariant }]}>{hint}</Text>}
    </View>
  );
}

export function EmailField(props: Omit<FieldProps, 'label'>) {
  return <Field label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" {...props} />;
}

export function PasswordField(props: Omit<FieldProps, 'label'>) {
  return <Field label="Password" secureTextEntry autoCapitalize="none" autoComplete="password" {...props} />;
}

export function LinkButton({ label, onPress, testID, danger = false }: { label: string; onPress: () => void; testID: string; danger?: boolean }) {
  const { theme, colorScheme } = useTheme();
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" testID={testID} style={styles.link}>
      <Text style={[styles.linkText, { color: danger ? ERROR_COLOR[colorScheme] : theme.colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export type LineState = 'done' | 'missing' | 'open' | 'plain';
const LINE_ICONS: Record<LineState, IconName> = { done: 'check-circle', missing: 'exclamation-circle', open: 'circle-o', plain: 'circle' };

/** One line of a list: a tick, a number or a warning, with a title, a text and sometimes a button. */
export function Line({ state = 'plain', number, title, text, children, testID }: {
  state?: LineState;
  number?: number;
  title: string;
  text?: string;
  children?: React.ReactNode;
  testID?: string;
}) {
  const { theme, colorScheme } = useTheme();
  const c = theme.colors;
  const color = { done: c.primary, missing: ERROR_COLOR[colorScheme], open: c.outline, plain: c.outline }[state];
  return (
    <View style={styles.line} testID={testID}>
      {number && state !== 'done' ? (
        <Text style={[styles.number, { color: c.primary }]}>{number}</Text>
      ) : (
        <FontAwesome name={LINE_ICONS[state]} size={state === 'plain' ? 7 : 20} color={color} style={styles.lineIcon} />
      )}
      <View style={styles.lineText}>
        <Text style={[styles.lineTitle, { color: c.onSurface }, !text && state === 'plain' && styles.lineOnly]}>{title}</Text>
        {text && <Text style={[styles.small, { color: c.onSurfaceVariant }]}>{text}</Text>}
        {children}
      </View>
    </View>
  );
}

/** A card with a small heading over its lines. */
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  const { colors: c } = useTheme().theme;
  return (
    <Card>
      {title && <Text style={[styles.sectionTitle, { color: c.onSurfaceVariant }]}>{title}</Text>}
      {children}
    </Card>
  );
}

/** The six words, numbered, with "Copy". */
export function SixWords({ words }: { words: string }) {
  const { colors: c } = useTheme().theme;
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(words);
    setCopied(true);
  };
  return (
    <Section title="Your six words">
      <View style={styles.words} testID="six-words">
        {words.split(' ').map((word, index) => (
          <Text key={word + index} style={[styles.word, { color: c.onSurface, borderColor: c.outlineVariant }]}>{`${index + 1}  ${word}`}</Text>
        ))}
      </View>
      <Button label={copied ? 'Copied' : 'Copy'} onPress={copy} kind="secondary" testID="words-copy" />
    </Section>
  );
}

export function CheckCode({ code, text }: { code: string; text: string }) {
  const { colors: c } = useTheme().theme;
  return (
    <View>
      <AppInputLabel>Check code</AppInputLabel>
      <Text style={[styles.code, { color: c.onSurface }]} testID="check-code">{code}</Text>
      <Text style={[styles.small, { color: c.onSurfaceVariant }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: { padding: 16 },
  headerTitle: { fontSize: 22 },
  content: { gap: 14 },
  intro: { gap: 8 },
  step: { fontSize: 13, fontWeight: '700' },
  title: { fontSize: 26, fontWeight: '700', lineHeight: 32 },
  lead: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  hint: { marginTop: 6 },
  working: { alignItems: 'center', gap: 16, paddingVertical: 32 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '700' },
  line: { flexDirection: 'row', gap: 12, paddingVertical: 6 },
  lineIcon: { width: 22, textAlign: 'center', alignSelf: 'flex-start', marginTop: 1 },
  number: { width: 22, fontSize: 16, fontWeight: '800', textAlign: 'center', lineHeight: 22 },
  lineText: { flex: 1, gap: 4 },
  lineTitle: { fontSize: 15, fontWeight: '700', lineHeight: 22 },
  lineOnly: { fontWeight: '400' },
  sectionTitle: { fontSize: 13, fontWeight: '700', marginBottom: 4 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  word: { width: '47%', borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, fontSize: 16, fontWeight: '600' },
  code: { fontSize: 26, fontWeight: '800', letterSpacing: 1, marginVertical: 4 },
});

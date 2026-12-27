import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome } from '@expo/vector-icons';
import { useTheme } from '../../providers/ThemeProvider';
import { useSharedStyles } from '../../theme/styles';

/** Buttons, notices and big icons for screens that explain and ask: backup and household. */
export type IconName = React.ComponentProps<typeof FontAwesome>['name'];

export const ERROR_COLOR = { dark: '#ffb4ab', light: '#b3261e' };

interface ButtonProps {
  label: string;
  onPress: () => void;
  testID: string;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}

export function Button({ label, onPress, testID, kind = 'primary', disabled = false }: ButtonProps) {
  const { theme, colorScheme } = useTheme();
  const shared = useSharedStyles();
  const c = theme.colors;
  const look = {
    primary: { box: { backgroundColor: c.primary, borderColor: c.primary }, text: c.onPrimary },
    secondary: { box: { borderColor: c.outline }, text: c.primary },
    danger: { box: { borderColor: ERROR_COLOR[colorScheme] }, text: ERROR_COLOR[colorScheme] },
  }[kind];
  return (
    <TouchableOpacity
      style={[shared.buttons.primaryLarge, styles.button, look.box, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      testID={testID}
    >
      <Text style={[shared.buttons.primaryLargeText, styles.buttonText, { color: look.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export type Tone = 'warning' | 'error' | 'neutral' | 'good';

const useToneColor = (tone: Tone) => {
  const { theme, colorScheme } = useTheme();
  const { secondary, outline, primary } = theme.colors;
  return { warning: secondary, error: ERROR_COLOR[colorScheme], neutral: outline, good: primary }[tone];
};

interface BannerProps {
  tone: Tone;
  title: string;
  text?: string;
  detail?: string;
  testID?: string;
}

const BANNER_ICONS: Partial<Record<Tone, IconName>> = { neutral: 'info-circle', good: 'check-circle' };

export function Banner({ tone, title, text, detail, testID }: BannerProps) {
  const { colors: c } = useTheme().theme;
  const color = useToneColor(tone);
  return (
    <View style={[styles.banner, { borderColor: `${color}5C`, backgroundColor: `${color}1A` }]} testID={testID}>
      <FontAwesome name={BANNER_ICONS[tone] ?? 'exclamation-triangle'} size={18} color={color} style={styles.bannerIcon} />
      <View style={styles.grow}>
        <Text style={[styles.bannerTitle, { color: c.onSurface }]}>{title}</Text>
        {text && <Text style={[styles.bannerText, { color: c.onSurface }]}>{text}</Text>}
        {detail && <Text style={[styles.small, styles.detail, { color: c.onSurfaceVariant }]}>{detail}</Text>}
      </View>
    </View>
  );
}

export function Hero({ icon, tone, title, lead }: { icon: IconName; tone: Tone; title: string; lead: string }) {
  const { colors: c } = useTheme().theme;
  const color = useToneColor(tone);
  return (
    <View style={styles.hero}>
      <View style={[styles.heroIcon, { backgroundColor: `${color}1F` }]}>
        <FontAwesome name={icon} size={40} color={color} />
      </View>
      <Text style={[styles.heroTitle, { color: c.onSurface }]}>{title}</Text>
      <Text style={[styles.lead, styles.centered, { color: c.onSurfaceVariant }]}>{lead}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  lead: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  centered: { textAlign: 'center' },
  button: { borderWidth: 1, minHeight: 52, paddingVertical: 14 },
  buttonText: { fontSize: 15 },
  disabled: { opacity: 0.5 },
  banner: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 },
  bannerIcon: { marginTop: 2 },
  bannerTitle: { fontSize: 14, fontWeight: '700', lineHeight: 20 },
  bannerText: { fontSize: 14, lineHeight: 20 },
  detail: { marginTop: 8 },
  hero: { alignItems: 'center', gap: 12, paddingTop: 24, paddingBottom: 8 },
  heroIcon: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 26, fontWeight: '700', textAlign: 'center' },
});

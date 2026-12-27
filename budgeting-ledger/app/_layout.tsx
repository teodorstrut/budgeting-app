import { Stack } from "expo-router";
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ThemeProvider, useTheme } from "../providers/ThemeProvider";
import { Platform, ScrollView, Text, View } from "react-native";
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import * as SplashScreen from 'expo-splash-screen';

// Keep the splash screen visible until the DB is ready.
SplashScreen.preventAutoHideAsync();

function ThemedRoot({ children }: { children: React.ReactNode }) {
  const { theme, colorScheme } = useTheme();
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.colors.surface }}>
      {/* The clock and icons of the phone. The app has its own theme, so the phone's setting does not fit them. */}
      <StatusBar style={colorScheme === 'light' ? 'dark' : 'light'} />
      {children}
    </GestureHandlerRootView>
  );
}

function ThemedStack() {
  const { theme } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.surface },
      }}
    />
  );
}

export default function RootLayout() {
  const [dbReady, setDbReady] = useState(Platform.OS === 'web');
  const [dbError, setDbError] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const initDb = async () => {
      const { initDbConnection } = await import('../database/connection');
      await initDbConnection();
      const { initDatabase } = await import('../database/schema');
      initDatabase();
      const { removeSheetsLeftovers } = await import('../database/sheetsCleanup');
      // Not worth keeping the app closed for: if it fails, the next start tries again.
      await removeSheetsLeftovers().catch((e) => console.warn('[DB] Google Sheets clean-up failed:', e));
    };

    initDb()
      .then(() => {
        setDbReady(true);
      })
      .catch((e) => {
        // DB failed to open entirely — this is unrecoverable.
        // setDbReady stays false so screens never render with a null DB.
        console.error('[DB] Fatal init error:', e);
        setDbError(e instanceof Error ? `${e.name}: ${e.message}\n\n${e.stack ?? ''}` : String(e));
      })
      .finally(() => {
        SplashScreen.hideAsync();
      });
  }, []);

  useEffect(() => {
    if (!dbReady || Platform.OS === 'web') return;
    // After the first screen is there. Without the internet, the next start or the household screen asks again.
    const look = async () => {
      const { householdRepository } = await import('../database/repositories/householdRepository');
      if (householdRepository.get()?.status !== 'connected') return;
      const { lookAtHousehold } = await import('../services/household/flows');
      await lookAtHousehold();
    };
    look().catch(() => {});
  }, [dbReady]);

  if (dbError) {
    return (
      <View style={{ flex: 1, backgroundColor: "#fff", paddingTop: 48 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: '#b00020' }}>
            Database failed to open
          </Text>
          <Text selectable style={{ fontSize: 12, color: '#000' }}>
            {dbError}
          </Text>
        </ScrollView>
      </View>
    );
  }

  if (!dbReady) {
    return null;
  }

  return (
    <ThemeProvider>
      <ThemedRoot>
        <ThemedStack />
      </ThemedRoot>
    </ThemeProvider>
  );
}

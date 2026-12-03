import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { getDefaultApiBaseUrl } from './src/api';
import { HomeScreen } from './src/screens/HomeScreen';
import { InCallScreen } from './src/screens/InCallScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { AuthUser, CallActionResponse } from './src/types';

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(getDefaultApiBaseUrl());
  const [session, setSession] = useState<{ token: string; user: AuthUser } | null>(null);
  const [activeCall, setActiveCall] = useState<CallActionResponse | null>(null);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.shell}>
        {!session ? (
          <LoginScreen
            apiBaseUrl={apiBaseUrl}
            onChangeApiBaseUrl={setApiBaseUrl}
            onLoggedIn={(token, user) => setSession({ token, user })}
          />
        ) : activeCall ? (
          <InCallScreen
            apiBaseUrl={apiBaseUrl}
            token={session.token}
            initialCall={activeCall}
            onDone={() => setActiveCall(null)}
          />
        ) : (
          <HomeScreen
            apiBaseUrl={apiBaseUrl}
            token={session.token}
            user={session.user}
            onCallStarted={(res) => setActiveCall(res)}
            onSignOut={() => {
              setActiveCall(null);
              setSession(null);
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingTop: Platform.OS === 'android' ? 36 : Platform.OS === 'ios' ? 48 : 16,
  },
  shell: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
});

import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text } from 'react-native';
import { api, API_URL, isNetworkError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSync } from '../lib/sync';
import { Banner, BigButton, Card, colors } from '../components/ui';

/** Account screen: who is signed in, sign out, and delete the account (App Store rule 5.1.1(v)). */
export default function Account() {
  const { user, signOut } = useAuth();
  const { pending } = useSync();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waiting = user?.role === 'driver' ? pending.filter((p) => !p.failed).length : 0;
  const unsent = waiting ? `\n\n${waiting} update(s) on this phone have not been sent yet and will be lost.` : '';

  const leave = async () => {
    await signOut();
    router.replace('/login');
  };

  const confirmSignOut = () => {
    if (!waiting) return void leave();
    Alert.alert('Sign out?', `${waiting} update(s) have not been sent yet and will be lost.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: leave },
    ]);
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/api/me', { method: 'DELETE' });
      await leave();
      Alert.alert('Account deleted', 'Your account is deleted and you are signed out.');
    } catch (e) {
      setError(isNetworkError(e) ? 'No connection. Connect to the internet and try again.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      `Your sign-in is removed for good and you cannot sign in again. Service records stay with TRU Homestay as the law requires. This cannot be undone.${unsent}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void remove() },
      ],
    );

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Text style={{ fontSize: 14, color: colors.muted }}>Signed in as</Text>
        <Text style={{ fontSize: 20, fontWeight: '700', marginBottom: 2 }}>{user?.fullName}</Text>
        <Text style={{ fontSize: 15, color: colors.muted, marginBottom: 14 }}>{user?.role === 'driver' ? 'Driver' : 'Client'}</Text>
        <BigButton title="Sign out" variant="secondary" onPress={confirmSignOut} />
      </Card>

      <Card>
        <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 6 }}>Delete account</Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text, marginBottom: 14 }}>
          Removes your sign-in for good. Service records stay with TRU Homestay as the law requires. To have all your information deleted, email hi@truhomestay.ca.
        </Text>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <BigButton title="Delete my account" variant="danger" loading={busy} onPress={confirmDelete} />
      </Card>

      <Pressable onPress={() => Linking.openURL(`${API_URL}/privacy`)} accessibilityRole="link" hitSlop={10} style={{ alignSelf: 'center', marginTop: 8, padding: 6 }}>
        <Text style={{ color: colors.primary, fontSize: 16 }}>Privacy Policy</Text>
      </Pressable>
      <Pressable onPress={() => Linking.openURL(`${API_URL}/support`)} accessibilityRole="link" hitSlop={10} style={{ alignSelf: 'center', padding: 6 }}>
        <Text style={{ color: colors.primary, fontSize: 16 }}>Support</Text>
      </Pressable>
    </ScrollView>
  );
}

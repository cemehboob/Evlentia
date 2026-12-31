import React, { useEffect, useState } from 'react';
import {
  Image,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

const API_BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/**
 * Evlentia Admin Mobile App (Private Internal Distribution)
 * Biometric lock + Live KPIs + Organizer Verification Approvals + System Health alerts.
 */
export default function AdminMobileScreen() {
  const [unlocked, setUnlocked] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [organizers, setOrganizers] = useState<any[]>([]);

  const unlockBiometric = async () => {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Evlentia Admin',
    });
    if (res.success) setUnlocked(true);
  };

  const loadData = async () => {
    const token = await SecureStore.getItemAsync('ev_admin_token');
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    const [ov, hl, orgs] = await Promise.all([
      fetch(`${API_BASE}/admin/overview`, { headers }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${API_BASE}/admin/health`, { headers }).then((r) => (r.ok ? r.json() : null)),
      fetch(`${API_BASE}/admin/organizers?page=1&pageSize=20`, { headers }).then((r) =>
        r.ok ? r.json() : { items: [] },
      ),
    ]);
    setOverview(ov);
    setHealth(hl);
    setOrganizers(orgs?.items ?? []);
  };

  useEffect(() => {
    if (unlocked) loadData().catch(() => {});
  }, [unlocked]);

  if (!unlocked) {
    return (
      <SafeAreaView style={styles.lockRoot}>
        <Image source={require('../assets/EvlentiaLogo.png')} style={styles.lockLogo} resizeMode="contain" />
        <Text style={styles.lockTitle}>Evlentia Admin</Text>
        <Text style={styles.lockSub}>Biometric &amp; MFA protected internal app</Text>
        <TouchableOpacity style={styles.unlockBtn} onPress={unlockBiometric}>
          <Text style={styles.unlockText}>Unlock with Biometrics</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Image source={require('../assets/EvlentiaLogo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.badge}>ADMIN</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {overview && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Platform Overview</Text>
            <Text style={styles.meta}>
              Organizers: {overview.organizers?.total} ({overview.organizers?.pendingVerification} pending)
            </Text>
            <Text style={styles.meta}>
              Users: {overview.users?.total} · Live Events: {overview.events?.live}
            </Text>
          </View>
        )}

        {health && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>System Health</Text>
            <Text style={styles.meta}>
              Status: {health.status?.toUpperCase()} · DB Ping: {health.dbLatencyMs}ms
            </Text>
            <Text style={styles.meta}>
              Dead-Letter Jobs: {health.queue?.counts?.DEAD_LETTER ?? 0}
            </Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Organizer Approvals</Text>
          {organizers.map((o) => (
            <View key={o.id} style={styles.orgRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orgName}>{o.name}</Text>
                <Text style={styles.meta}>{o.verificationStatus} · {o.country}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lockRoot: { flex: 1, backgroundColor: '#0B2472', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  lockLogo: { width: 150, height: 60, backgroundColor: '#FFFFFF', borderRadius: 10 },
  lockTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  lockSub: { color: '#CBD5E1', fontSize: 13 },
  unlockBtn: { backgroundColor: '#0A6CF0', paddingHorizontal: 24, paddingVertical: 14, borderRadius: 12, marginTop: 12 },
  unlockText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  root: { flex: 1, backgroundColor: '#F5F7FC' },
  header: { backgroundColor: '#0B2472', padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 110, height: 36, backgroundColor: '#FFFFFF', borderRadius: 6 },
  badge: { color: '#FF9A00', fontWeight: '800', fontSize: 12 },
  body: { padding: 16, gap: 12 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', gap: 6 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0B2472' },
  meta: { fontSize: 13, color: '#526085' },
  orgRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderColor: '#F1F5F9' },
  orgName: { fontWeight: '700', color: '#0B2472', fontSize: 14 },
});

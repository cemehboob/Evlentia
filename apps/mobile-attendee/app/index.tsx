import React, { useEffect, useState } from 'react';
import {
  FlatList,
  Image,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Brightness from 'expo-brightness';

const API_BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

interface PublicEvent {
  id: string;
  slug: string;
  title: string;
  city?: string | null;
  country?: string | null;
  startsAt: string;
  currency: string;
}

/**
 * Evlentia Attendee Mobile App — Explore Events, Offline QR Passes (with brightness boost),
 * and Guest OTP Ticket Lookup.
 */
export default function AttendeeHomeScreen() {
  const [tab, setTab] = useState<'explore' | 'passes' | 'find'>('explore');
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [query, setQuery] = useState('');
  const [cachedPasses, setCachedPasses] = useState<any[]>([]);
  const [lookupContact, setLookupContact] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/public/events${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then((r) => r.json())
      .then((d) => setEvents(d.items ?? []))
      .catch(() => {});
  }, [query]);

  useEffect(() => {
    SecureStore.getItemAsync('ev_cached_passes')
      .then((raw) => {
        if (raw) setCachedPasses(JSON.parse(raw));
      })
      .catch(() => {});
  }, []);

  // Boost screen brightness automatically when viewing QR Passes
  useEffect(() => {
    if (tab === 'passes') {
      Brightness.setBrightnessAsync(1.0).catch(() => {});
    }
  }, [tab]);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Image source={require('../assets/EvlentiaLogo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.tagline}>One Platform. Every Event.</Text>
      </View>

      <View style={styles.tabs}>
        {(['explore', 'passes', 'find'] as const).map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setTab(t)}
            style={[styles.tab, tab === t && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'explore' ? 'Explore' : t === 'passes' ? 'My Passes' : 'Find Ticket'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'explore' && (
        <View style={styles.content}>
          <TextInput
            style={styles.input}
            placeholder="Search events by title or city..."
            value={query}
            onChangeText={setQuery}
          />
          <FlatList
            data={events}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.cardMeta}>
                  {[item.city, item.country].filter(Boolean).join(', ') || 'Online'} ·{' '}
                  {new Date(item.startsAt).toLocaleDateString()}
                </Text>
              </View>
            )}
          />
        </View>
      )}

      {tab === 'passes' && (
        <View style={styles.content}>
          <Text style={styles.sectionNote}>
            Offline-cached QR passes (screen brightness boosted for fast gate scanning).
          </Text>
          {cachedPasses.length === 0 ? (
            <Text style={styles.empty}>No passes cached yet. Sign in or use Find Ticket.</Text>
          ) : (
            cachedPasses.map((p) => (
              <View key={p.reference} style={styles.card}>
                <Text style={styles.cardTitle}>{p.event?.title}</Text>
                <Text style={styles.cardMeta}>Ref: {p.reference}</Text>
              </View>
            ))
          )}
        </View>
      )}

      {tab === 'find' && (
        <View style={styles.content}>
          <Text style={styles.sectionNote}>
            Enter your email or mobile number to receive a 6-digit OTP and unlock your passes.
          </Text>
          <TextInput
            style={styles.input}
            placeholder="you@example.com or +973..."
            value={lookupContact}
            onChangeText={setLookupContact}
          />
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={async () => {
              const res = await fetch(`${API_BASE}/public/passes/lookup/request-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contact: lookupContact.trim() }),
              });
              setStatusMsg(res.ok ? 'Verification code sent! Check your email or SMS.' : 'Unable to send code.');
            }}
          >
            <Text style={styles.primaryBtnText}>Send 6-Digit Code</Text>
          </TouchableOpacity>
          {statusMsg && <Text style={styles.status}>{statusMsg}</Text>}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7FC' },
  header: { backgroundColor: '#0B2472', padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 110, height: 36, backgroundColor: '#FFFFFF', borderRadius: 6 },
  tagline: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  tabs: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderColor: '#D5DFEE' },
  tab: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  tabActive: { borderBottomWidth: 3, borderColor: '#0A6CF0' },
  tabText: { fontSize: 13, color: '#526085', fontWeight: '600' },
  tabTextActive: { color: '#0A6CF0' },
  content: { flex: 1, padding: 16, gap: 12 },
  input: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5DFEE', borderRadius: 10, padding: 12, fontSize: 14 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#E2E8F0' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0B2472' },
  cardMeta: { fontSize: 12, color: '#526085', marginTop: 4 },
  sectionNote: { fontSize: 12, color: '#526085' },
  empty: { fontSize: 13, color: '#64748B', textAlign: 'center', marginTop: 32 },
  primaryBtn: { backgroundColor: '#0A6CF0', borderRadius: 10, padding: 14, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  status: { fontSize: 13, color: '#12945A', fontWeight: '600' },
});

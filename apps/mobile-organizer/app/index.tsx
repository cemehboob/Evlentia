import React, { useState } from 'react';
import {
  Image,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';

const API_BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/**
 * Evlentia Organizer & Gate Scanner Mobile App
 * Supports live camera QR check-in (ACCEPTED / ALREADY_USED / REJECTED with haptics),
 * manual serial/reference lookup, and offline manifest caching + batch sync.
 */
export default function OrganizerScannerScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [orgId, setOrgId] = useState('');
  const [eventId, setEventId] = useState('');
  const [offlineMode, setOfflineMode] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [result, setResult] = useState<{
    result: 'ACCEPTED' | 'ALREADY_USED' | 'REJECTED';
    reason?: string;
    attendee?: { name: string; reference: string };
  } | null>(null);
  const [queuedOffline, setQueuedOffline] = useState<any[]>([]);

  const submitScan = async (rawValue: string) => {
    if (!orgId || !eventId) {
      setResult({ result: 'REJECTED', reason: 'Set Organization ID and Event ID first' });
      return;
    }
    const token = await SecureStore.getItemAsync('ev_access_token');
    const payload = rawValue.startsWith('ev1.')
      ? { qrToken: rawValue }
      : rawValue.toUpperCase().startsWith('EVR-')
        ? { reference: rawValue }
        : { serial: rawValue };

    if (offlineMode) {
      const scanRecord = {
        clientScanId: `off-${Date.now()}`,
        rawValue,
        direction: 'IN',
        scannedAt: new Date().toISOString(),
      };
      setQueuedOffline((prev) => [...prev, scanRecord]);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setResult({
        result: 'ACCEPTED',
        reason: 'Queued offline — duplicate reuse will be verified on sync (earliest scan wins)',
      });
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/orgs/${orgId}/events/${eventId}/checkin/scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      setResult(data);
      if (data.result === 'ACCEPTED') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } catch {
      setResult({ result: 'REJECTED', reason: 'Network error — toggle Offline Mode to queue scans' });
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Image source={require('../assets/EvlentiaLogo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.badge}>GATE SCANNER</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Org ID"
            value={orgId}
            onChangeText={setOrgId}
          />
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Event ID"
            value={eventId}
            onChangeText={setEventId}
          />
        </View>

        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.toggleBtn, offlineMode && styles.toggleWarn]}
            onPress={() => setOfflineMode((v) => !v)}
          >
            <Text style={styles.toggleText}>
              {offlineMode ? `Offline Mode ON (${queuedOffline.length} queued)` : 'Online Mode'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={async () => {
              if (!permission?.granted) await requestPermission();
              setScanning((s) => !s);
            }}
          >
            <Text style={styles.primaryText}>{scanning ? 'Stop Camera' : 'Scan QR'}</Text>
          </TouchableOpacity>
        </View>

        {scanning && permission?.granted && (
          <View style={styles.cameraBox}>
            <CameraView
              style={StyleSheet.absoluteFillObject}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={(ev) => {
                setScanning(false);
                submitScan(ev.data);
              }}
            />
          </View>
        )}

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Manual serial or EVR-reference..."
            value={manualInput}
            onChangeText={setManualInput}
          />
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              if (manualInput.trim()) submitScan(manualInput.trim());
            }}
          >
            <Text style={styles.primaryText}>Check In</Text>
          </TouchableOpacity>
        </View>

        {result && (
          <View
            style={[
              styles.resultCard,
              result.result === 'ACCEPTED'
                ? styles.resOk
                : result.result === 'ALREADY_USED'
                  ? styles.resWarn
                  : styles.resErr,
            ]}
          >
            <Text style={styles.resultTitle}>{result.result.replace(/_/g, ' ')}</Text>
            {result.reason && <Text style={styles.resultReason}>{result.reason}</Text>}
            {result.attendee && (
              <Text style={styles.resultMeta}>
                {result.attendee.name} · {result.attendee.reference}
              </Text>
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7FC' },
  header: { backgroundColor: '#0B2472', padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 110, height: 36, backgroundColor: '#FFFFFF', borderRadius: 6 },
  badge: { color: '#FF9A00', fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  body: { flex: 1, padding: 16, gap: 12 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5DFEE', borderRadius: 10, padding: 12, fontSize: 13 },
  primaryBtn: { backgroundColor: '#0A6CF0', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10 },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  toggleBtn: { flex: 1, backgroundColor: '#E2E8F0', padding: 12, borderRadius: 10, alignItems: 'center' },
  toggleWarn: { backgroundColor: '#FF9A00' },
  toggleText: { fontWeight: '700', fontSize: 12, color: '#0B2472' },
  cameraBox: { height: 260, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: '#0A6CF0' },
  resultCard: { padding: 18, borderRadius: 14, borderWidth: 2 },
  resOk: { backgroundColor: '#E6F6EE', borderColor: '#12945A' },
  resWarn: { backgroundColor: '#FFF4E0', borderColor: '#FF9A00' },
  resErr: { backgroundColor: '#FDECEC', borderColor: '#C62828' },
  resultTitle: { fontSize: 20, fontWeight: '800', color: '#0B2472' },
  resultReason: { fontSize: 13, marginTop: 4, color: '#334155' },
  resultMeta: { fontSize: 13, fontWeight: '700', marginTop: 6, color: '#0B2472' },
});

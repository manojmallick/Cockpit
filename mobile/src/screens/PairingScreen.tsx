// mobile/src/screens/PairingScreen.tsx: Machine pairing UI for Android Cockpit.

import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { pairMachine } from '../services/api';
import { savePairedMachine } from '../services/storage';
import type { PairedMachine } from '../types';

interface PairingScreenProps {
  onPaired: (machine: PairedMachine) => void;
  onCancel?: () => void;
  hasExistingMachines: boolean;
}

export const PairingScreen: React.FC<PairingScreenProps> = ({
  onPaired,
  onCancel,
  hasExistingMachines
}) => {
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('4317');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState('Android Phone');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePair = async () => {
    setError(null);
    if (!host.trim()) {
      setError('Host IP or hostname is required');
      return;
    }
    const cleanCode = (code || '').replace(/[^A-Za-z0-9]/g, '');
    if (cleanCode.length !== 8) {
      setError('Pairing code must be 8 alphanumeric characters');
      return;
    }

    setLoading(true);
    try {
      const paired = await pairMachine({
        host: host.trim(),
        port: parseInt(port, 10) || 4317,
        code: cleanCode,
        deviceName: deviceName.trim() || 'Android Phone'
      });
      await savePairedMachine(paired);
      onPaired(paired);
    } catch (err: any) {
      setError(err?.message || 'Failed to pair machine. Check host, port, and code.');
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateScan = () => {
    // Helper to simulate QR scan for test / quick input
    setCode('TEST-1234');
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.title}>Pair Cockpit Machine</Text>
          <Text style={styles.subtitle}>
            Run <Text style={styles.codeText}>node server.mjs --pair</Text> on your Mac and enter the 8-character code or scan the QR.
          </Text>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <View style={styles.formGroup}>
          <Text style={styles.label}>Mac Host / IP Address</Text>
          <TextInput
            style={styles.input}
            value={host}
            onChangeText={setHost}
            placeholder="e.g. 192.168.1.50 or 127.0.0.1"
            placeholderTextColor="#8b949e"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Port</Text>
          <TextInput
            style={styles.input}
            value={port}
            onChangeText={setPort}
            placeholder="4317"
            placeholderTextColor="#8b949e"
            keyboardType="number-pad"
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>One-Time Pairing Code</Text>
          <TextInput
            style={[styles.input, styles.codeInput]}
            value={code}
            onChangeText={(t) => setCode((t || '').toUpperCase())}
            placeholder="ABCD-1234"
            placeholderTextColor="#8b949e"
            autoCapitalize="characters"
            maxLength={10}
            autoCorrect={false}
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>This Device Name</Text>
          <TextInput
            style={styles.input}
            value={deviceName}
            onChangeText={setDeviceName}
            placeholder="Android Phone"
            placeholderTextColor="#8b949e"
          />
        </View>

        <TouchableOpacity
          style={[styles.primaryButton, loading && styles.buttonDisabled]}
          onPress={handlePair}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.primaryButtonText}>Pair Machine</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={handleSimulateScan}
        >
          <Text style={styles.secondaryButtonText}>Simulate QR Code Scan</Text>
        </TouchableOpacity>

        {hasExistingMachines && onCancel && (
          <TouchableOpacity style={styles.cancelButton} onPress={onCancel}>
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1117'
  },
  scrollContent: {
    padding: 24,
    paddingTop: 48
  },
  header: {
    marginBottom: 24
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#f0f6fc',
    marginBottom: 8
  },
  subtitle: {
    fontSize: 14,
    color: '#8b949e',
    lineHeight: 20
  },
  codeText: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#58a6ff'
  },
  errorBox: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    marginBottom: 20
  },
  errorText: {
    color: '#ff7b72',
    fontSize: 14
  },
  formGroup: {
    marginBottom: 16
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#c9d1d9',
    marginBottom: 6
  },
  input: {
    backgroundColor: '#161b22',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    color: '#f0f6fc',
    padding: 12,
    fontSize: 15
  },
  codeInput: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 2
  },
  primaryButton: {
    backgroundColor: '#238636',
    borderRadius: 6,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12
  },
  buttonDisabled: {
    opacity: 0.6
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600'
  },
  secondaryButton: {
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12
  },
  secondaryButtonText: {
    color: '#58a6ff',
    fontSize: 14,
    fontWeight: '500'
  },
  cancelButton: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8
  },
  cancelButtonText: {
    color: '#8b949e',
    fontSize: 14
  }
});

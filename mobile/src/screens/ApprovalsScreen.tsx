// mobile/src/screens/ApprovalsScreen.tsx: Remote approval review and decision UI for agent sessions.

import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Platform
} from 'react-native';
import type { ApprovalRequest } from '../types';

interface ApprovalsScreenProps {
  approvals: ApprovalRequest[];
  onDecide: (approval: ApprovalRequest, decision: 'approve' | 'reject') => Promise<void>;
  onBack: () => void;
}

export const ApprovalsScreen: React.FC<ApprovalsScreenProps> = ({
  approvals,
  onDecide,
  onBack
}) => {
  const [actingId, setActingId] = useState<string | null>(null);

  const handleDecision = async (approval: ApprovalRequest, decision: 'approve' | 'reject') => {
    setActingId(approval.id);
    try {
      await onDecide(approval, decision);
    } finally {
      setActingId(null);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Navigation */}
      <View style={styles.navBar}>
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.navTitle}>
          Agent Approvals ({approvals.length})
        </Text>
        <View style={{ width: 50 }} />
      </View>

      <FlatList
        data={approvals}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const isActing = actingId === item.id;
          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.agentBadge}>
                  <Text style={styles.agentBadgeText}>
                    🤖 {(item.agent || 'agent').toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.machineTag}>
                  {item.machineName || 'Mac'} · {item.projectId}
                </Text>
              </View>

              <Text style={styles.sectionTitle}>Requested Command:</Text>
              <View style={styles.commandBox}>
                <Text style={styles.commandText}>$ {item.command}</Text>
              </View>

              {item.diff && (
                <View style={styles.diffBox}>
                  <Text style={styles.diffTitle}>Proposed Diff:</Text>
                  <Text style={styles.diffText} numberOfLines={6}>
                    {item.diff}
                  </Text>
                </View>
              )}

              <Text style={styles.timeoutNotice}>
                ⏰ Requires authorization · Default timeout rejects automatically
              </Text>

              {isActing ? (
                <ActivityIndicator style={styles.loader} color="#58a6ff" />
              ) : (
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={styles.rejectButton}
                    onPress={() => handleDecision(item, 'reject')}
                  >
                    <Text style={styles.rejectButtonText}>✕ Reject</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.approveButton}
                    onPress={() => handleDecision(item, 'approve')}
                  >
                    <Text style={styles.approveButtonText}>✓ Approve</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>🛡️</Text>
            <Text style={styles.emptyTitle}>No Pending Approvals</Text>
            <Text style={styles.emptySubtext}>
              All agent commands are either auto-allowed by policy or already resolved.
            </Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1117'
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161b22',
    borderBottomColor: '#30363d',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingTop: Platform.OS === 'ios' ? 48 : (Platform.OS === 'android' ? 36 : 14)
  },
  backButton: {
    paddingRight: 12
  },
  backButtonText: {
    color: '#58a6ff',
    fontSize: 15,
    fontWeight: '600'
  },
  navTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#f0f6fc',
    textAlign: 'center'
  },
  listContent: {
    padding: 16
  },
  card: {
    backgroundColor: '#161b22',
    borderColor: '#d29922',
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  agentBadge: {
    backgroundColor: '#1b2333',
    borderColor: '#388bfd',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3
  },
  agentBadgeText: {
    color: '#58a6ff',
    fontSize: 12,
    fontWeight: '700'
  },
  machineTag: {
    color: '#8b949e',
    fontSize: 12,
    fontWeight: '600'
  },
  sectionTitle: {
    fontSize: 12,
    color: '#8b949e',
    fontWeight: '600',
    marginBottom: 6
  },
  commandBox: {
    backgroundColor: '#0d1117',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginBottom: 10
  },
  commandText: {
    color: '#f0f6fc',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 13,
    fontWeight: '600'
  },
  diffBox: {
    backgroundColor: '#0d1117',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginBottom: 10
  },
  diffTitle: {
    color: '#8b949e',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4
  },
  diffText: {
    color: '#7ee787',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 11
  },
  timeoutNotice: {
    fontSize: 11,
    color: '#d29922',
    marginBottom: 12
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12
  },
  rejectButton: {
    flex: 1,
    backgroundColor: '#21262d',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 12,
    alignItems: 'center'
  },
  rejectButtonText: {
    color: '#ff7b72',
    fontWeight: '700',
    fontSize: 14
  },
  approveButton: {
    flex: 1,
    backgroundColor: '#238636',
    borderRadius: 6,
    paddingVertical: 12,
    alignItems: 'center'
  },
  approveButtonText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14
  },
  loader: {
    paddingVertical: 12
  },
  emptyContainer: {
    paddingVertical: 64,
    alignItems: 'center'
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f0f6fc',
    marginBottom: 6
  },
  emptySubtext: {
    fontSize: 13,
    color: '#8b949e',
    textAlign: 'center',
    paddingHorizontal: 32
  }
});

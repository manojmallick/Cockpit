// mobile/src/screens/AuditLogScreen.tsx: Immutable audit log viewer for all agent commands and decisions.

import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Platform
} from 'react-native';
import type { AuditLogEntry } from '../types';

interface AuditLogScreenProps {
  entries: AuditLogEntry[];
  loading?: boolean;
  onRefresh: () => Promise<void>;
  onBack: () => void;
}

export const AuditLogScreen: React.FC<AuditLogScreenProps> = ({
  entries,
  loading = false,
  onRefresh,
  onBack
}) => {
  const [filter, setFilter] = useState<'all' | 'approved' | 'rejected' | 'auto_allow'>('all');

  const filteredEntries = useMemo(() => {
    if (filter === 'all') return entries;
    if (filter === 'approved') return entries.filter((e) => e.decision === 'approved');
    if (filter === 'rejected') return entries.filter((e) => e.decision === 'rejected' || e.decision === 'deny_policy' || e.decision === 'timed_out');
    if (filter === 'auto_allow') return entries.filter((e) => e.decision === 'auto_allow');
    return entries;
  }, [entries, filter]);

  const getDecisionBadge = (decision: string) => {
    switch (decision) {
      case 'approved':
        return { label: '✔ APPROVED', style: styles.badgeApproved };
      case 'auto_allow':
        return { label: '⚡ AUTO-ALLOWED', style: styles.badgeAutoAllow };
      case 'rejected':
        return { label: '✖ REJECTED', style: styles.badgeRejected };
      case 'deny_policy':
        return { label: '🚫 DENIED (POLICY)', style: styles.badgeDenied };
      case 'timed_out':
        return { label: '⏱ TIMED OUT', style: styles.badgeTimeout };
      default:
        return { label: (decision || 'DECISION').toUpperCase(), style: styles.badgeDefault };
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Navigation */}
      <View style={styles.navBar}>
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.navTitle}>Audit Trail ({entries.length})</Text>
        <View style={{ width: 50 }} />
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'all' && styles.filterChipActive]}
          onPress={() => setFilter('all')}
        >
          <Text style={[styles.filterText, filter === 'all' && styles.filterTextActive]}>
            All ({entries.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'approved' && styles.filterChipActive]}
          onPress={() => setFilter('approved')}
        >
          <Text style={[styles.filterText, filter === 'approved' && styles.filterTextActive]}>
            Approved
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'auto_allow' && styles.filterChipActive]}
          onPress={() => setFilter('auto_allow')}
        >
          <Text style={[styles.filterText, filter === 'auto_allow' && styles.filterTextActive]}>
            Auto-Allowed
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, filter === 'rejected' && styles.filterChipActive]}
          onPress={() => setFilter('rejected')}
        >
          <Text style={[styles.filterText, filter === 'rejected' && styles.filterTextActive]}>
            Rejected/Denied
          </Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredEntries}
        keyExtractor={(item, idx) => `${item.timestamp}-${idx}`}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRefresh}
            tintColor="#58a6ff"
            colors={['#58a6ff']}
          />
        }
        renderItem={({ item }) => {
          const badge = getDecisionBadge(item.decision);
          const timeStr = item.timestamp
            ? item.timestamp.substring(0, 19).replace('T', ' ')
            : 'Unknown time';

          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={[styles.badge, badge.style]}>
                  <Text style={styles.badgeText}>{badge.label}</Text>
                </View>
                <Text style={styles.timestampText}>{timeStr}</Text>
              </View>

              <View style={styles.metaRow}>
                <Text style={styles.projectTag}>📁 {item.projectId}</Text>
                <Text style={styles.agentTag}>🤖 {(item.agent || 'agent').toUpperCase()}</Text>
                {item.deviceId && (
                  <Text style={styles.deviceTag}>📱 {item.deviceId}</Text>
                )}
              </View>

              <View style={styles.commandBox}>
                <Text style={styles.commandText}>$ {item.command}</Text>
              </View>

              {item.reason && (
                <Text style={styles.reasonText}>
                  Reason: {item.reason}
                </Text>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
              {loading ? 'Loading audit trail...' : 'No audit entries match filter'}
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
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 48 : (Platform.OS === 'android' ? 36 : 14),
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#30363d',
    backgroundColor: '#161b22'
  },
  backButton: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: '#21262d'
  },
  backButtonText: {
    color: '#58a6ff',
    fontSize: 14,
    fontWeight: '600'
  },
  navTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f0f6fc'
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#161b22',
    borderBottomWidth: 1,
    borderBottomColor: '#21262d'
  },
  filterChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: '#21262d',
    marginRight: 8
  },
  filterChipActive: {
    backgroundColor: '#1f6feb'
  },
  filterText: {
    color: '#8b949e',
    fontSize: 12,
    fontWeight: '600'
  },
  filterTextActive: {
    color: '#ffffff'
  },
  listContent: {
    padding: 16
  },
  card: {
    backgroundColor: '#161b22',
    borderWidth: 1,
    borderColor: '#30363d',
    borderRadius: 8,
    padding: 14,
    marginBottom: 12
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5
  },
  badgeApproved: {
    backgroundColor: '#238636'
  },
  badgeAutoAllow: {
    backgroundColor: '#1f6feb'
  },
  badgeRejected: {
    backgroundColor: '#da3633'
  },
  badgeDenied: {
    backgroundColor: '#8e1515'
  },
  badgeTimeout: {
    backgroundColor: '#d29922'
  },
  badgeDefault: {
    backgroundColor: '#6e7681'
  },
  timestampText: {
    color: '#8b949e',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace'
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10
  },
  projectTag: {
    color: '#58a6ff',
    fontSize: 12,
    fontWeight: '600'
  },
  agentTag: {
    color: '#bc8cff',
    fontSize: 12,
    fontWeight: '600'
  },
  deviceTag: {
    color: '#7ee787',
    fontSize: 12
  },
  commandBox: {
    backgroundColor: '#0d1117',
    borderWidth: 1,
    borderColor: '#21262d',
    borderRadius: 6,
    padding: 10,
    marginBottom: 8
  },
  commandText: {
    color: '#79c0ff',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13
  },
  reasonText: {
    color: '#8b949e',
    fontSize: 12,
    fontStyle: 'italic'
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center'
  },
  emptyText: {
    color: '#8b949e',
    fontSize: 14
  }
});

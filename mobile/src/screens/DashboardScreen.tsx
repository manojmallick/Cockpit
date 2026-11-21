// mobile/src/screens/DashboardScreen.tsx: Multi-project dashboard with health indicators and agent stats.

import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  TextInput,
  Platform
} from 'react-native';
import type { PairedMachine, ProjectSummary, MachineInfo, HealthStatus } from '../types';

interface DashboardScreenProps {
  machine: PairedMachine;
  machineInfo: MachineInfo | null;
  projects: ProjectSummary[];
  loading: boolean;
  onRefresh: () => void;
  onSelectProject: (projectId: string) => void;
  onAddMachine: () => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  machine,
  machineInfo,
  projects,
  loading,
  onRefresh,
  onSelectProject,
  onAddMachine
}) => {
  const [filterHealth, setFilterHealth] = useState<HealthStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const countAttention = projects.filter((p) => p.health === 'attention').length;
  const countWatch = projects.filter((p) => p.health === 'watch').length;
  const countOk = projects.filter((p) => p.health === 'ok').length;

  const filteredProjects = projects.filter((p) => {
    if (filterHealth !== 'all' && p.health !== filterHealth) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = p.name.toLowerCase().includes(q);
      const matchPath = p.path.toLowerCase().includes(q);
      const matchBranch = p.branch ? p.branch.toLowerCase().includes(q) : false;
      return matchName || matchPath || matchBranch;
    }
    return true;
  });

  const getHealthBadgeStyle = (health: HealthStatus) => {
    switch (health) {
      case 'attention':
        return styles.badgeAttention;
      case 'watch':
        return styles.badgeWatch;
      case 'ok':
      default:
        return styles.badgeOk;
    }
  };

  const getHealthTextStyle = (health: HealthStatus) => {
    switch (health) {
      case 'attention':
        return styles.badgeTextAttention;
      case 'watch':
        return styles.badgeTextWatch;
      case 'ok':
      default:
        return styles.badgeTextOk;
    }
  };

  return (
    <View style={styles.container}>
      {/* Machine Status Card */}
      <View style={styles.machineCard}>
        <View style={styles.machineInfoRow}>
          <View>
            <View style={styles.machineTitleRow}>
              <View style={styles.statusDot} />
              <Text style={styles.machineName}>{machine.name}</Text>
            </View>
            <Text style={styles.machineDetails}>
              {machine.host}:{machine.port} · {machineInfo ? `${machineInfo.platform}/${machineInfo.arch}` : 'Connected'}
            </Text>
          </View>
          <TouchableOpacity style={styles.addMachineButton} onPress={onAddMachine}>
            <Text style={styles.addMachineButtonText}>+ Pair</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Health Stats Filter Row */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, filterHealth === 'all' && styles.filterChipActive]}
          onPress={() => setFilterHealth('all')}
        >
          <Text style={[styles.filterChipText, filterHealth === 'all' && styles.filterChipTextActive]}>
            All ({projects.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterChip, filterHealth === 'attention' && styles.filterChipActiveAttention]}
          onPress={() => setFilterHealth('attention')}
        >
          <Text style={[styles.filterChipText, filterHealth === 'attention' && styles.filterChipTextAttention]}>
            Attention ({countAttention})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterChip, filterHealth === 'watch' && styles.filterChipActiveWatch]}
          onPress={() => setFilterHealth('watch')}
        >
          <Text style={[styles.filterChipText, filterHealth === 'watch' && styles.filterChipTextWatch]}>
            Watch ({countWatch})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterChip, filterHealth === 'ok' && styles.filterChipActiveOk]}
          onPress={() => setFilterHealth('ok')}
        >
          <Text style={[styles.filterChipText, filterHealth === 'ok' && styles.filterChipTextOk]}>
            OK ({countOk})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Filter projects by name or branch..."
          placeholderTextColor="#8b949e"
        />
      </View>

      {/* Projects List */}
      <FlatList
        data={filteredProjects}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRefresh}
            tintColor="#58a6ff"
            colors={['#58a6ff']}
          />
        }
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.projectCard}
            onPress={() => onSelectProject(item.id)}
            activeOpacity={0.7}
          >
            <View style={styles.projectHeader}>
              <Text style={styles.projectName}>{item.name}</Text>
              <View style={[styles.healthBadge, getHealthBadgeStyle(item.health)]}>
                <Text style={[styles.healthBadgeText, getHealthTextStyle(item.health)]}>
                  {item.health.toUpperCase()}
                </Text>
              </View>
            </View>

            <Text style={styles.projectSubtext} numberOfLines={1}>
              {item.branch ? `⎇ ${item.branch}` : 'no branch'} · {item.path}
            </Text>

            <View style={styles.badgesRow}>
              {item.uncommittedCount > 0 && (
                <View style={styles.uncommittedBadge}>
                  <Text style={styles.uncommittedBadgeText}>
                    ✎ {item.uncommittedCount} uncommitted
                  </Text>
                </View>
              )}

              {item.flagsCount > 0 && (
                <View style={styles.flagsBadge}>
                  <Text style={styles.flagsBadgeText}>
                    ⚑ {item.flagsCount} flag{item.flagsCount > 1 ? 's' : ''}
                  </Text>
                </View>
              )}

              {item.sessionsCount > 0 && (
                <View style={styles.sessionBadge}>
                  <Text style={styles.sessionBadgeText}>
                    🤖 {item.sessionsCount} agent session{item.sessionsCount > 1 ? 's' : ''}
                  </Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
              {loading ? 'Scanning projects...' : 'No projects match current filter'}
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
  machineCard: {
    backgroundColor: '#161b22',
    borderBottomColor: '#30363d',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingTop: Platform.OS === 'ios' ? 48 : 20
  },
  machineInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  machineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#3fb950',
    marginRight: 8
  },
  machineName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f0f6fc'
  },
  machineDetails: {
    fontSize: 12,
    color: '#8b949e',
    marginTop: 2
  },
  addMachineButton: {
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  addMachineButtonText: {
    color: '#58a6ff',
    fontSize: 13,
    fontWeight: '600'
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#0d1117',
    borderBottomColor: '#21262d',
    borderBottomWidth: 1
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#161b22',
    marginRight: 6
  },
  filterChipActive: {
    backgroundColor: '#30363d'
  },
  filterChipActiveAttention: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1
  },
  filterChipActiveWatch: {
    backgroundColor: '#37270b',
    borderColor: '#d29922',
    borderWidth: 1
  },
  filterChipActiveOk: {
    backgroundColor: '#102a1b',
    borderColor: '#3fb950',
    borderWidth: 1
  },
  filterChipText: {
    color: '#8b949e',
    fontSize: 12,
    fontWeight: '600'
  },
  filterChipTextActive: {
    color: '#f0f6fc'
  },
  filterChipTextAttention: {
    color: '#ff7b72'
  },
  filterChipTextWatch: {
    color: '#e3b341'
  },
  filterChipTextOk: {
    color: '#56d364'
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8
  },
  searchInput: {
    backgroundColor: '#161b22',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    color: '#f0f6fc',
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13
  },
  listContent: {
    padding: 16,
    paddingTop: 8
  },
  projectCard: {
    backgroundColor: '#161b22',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: 10
  },
  projectHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4
  },
  projectName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#f0f6fc',
    flex: 1,
    marginRight: 8
  },
  healthBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1
  },
  badgeAttention: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149'
  },
  badgeWatch: {
    backgroundColor: '#37270b',
    borderColor: '#d29922'
  },
  badgeOk: {
    backgroundColor: '#102a1b',
    borderColor: '#3fb950'
  },
  healthBadgeText: {
    fontSize: 10,
    fontWeight: '700'
  },
  badgeTextAttention: {
    color: '#ff7b72'
  },
  badgeTextWatch: {
    color: '#e3b341'
  },
  badgeTextOk: {
    color: '#56d364'
  },
  projectSubtext: {
    fontSize: 12,
    color: '#8b949e',
    marginBottom: 10
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6
  },
  uncommittedBadge: {
    backgroundColor: '#2d1f05',
    borderColor: '#9e6a03',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  uncommittedBadgeText: {
    color: '#f0883e',
    fontSize: 11
  },
  flagsBadge: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  flagsBadgeText: {
    color: '#ff7b72',
    fontSize: 11
  },
  sessionBadge: {
    backgroundColor: '#1b2333',
    borderColor: '#388bfd',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  sessionBadgeText: {
    color: '#58a6ff',
    fontSize: 11
  },
  emptyContainer: {
    paddingVertical: 48,
    alignItems: 'center'
  },
  emptyText: {
    color: '#8b949e',
    fontSize: 14
  }
});

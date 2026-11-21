// mobile/src/screens/DashboardScreen.tsx: Multi-project dashboard with health indicators, agent stats, and fleet aggregation.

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
import type {
  PairedMachine,
  ProjectSummary,
  MachineInfo,
  HealthStatus,
  AggregatedProject
} from '../types';

interface DashboardScreenProps {
  machines: PairedMachine[];
  activeMachine: PairedMachine | null;
  machineInfo: MachineInfo | null;
  projects: ProjectSummary[];
  aggregatedProjects: AggregatedProject[];
  pendingApprovalsCount?: number;
  onOpenApprovals?: () => void;
  onOpenAudit?: () => void;
  onRescan?: () => void;
  viewMode: 'machine' | 'fleet';
  onToggleViewMode: (mode: 'machine' | 'fleet') => void;
  onSelectMachine: (machineId: string) => void;
  loading: boolean;
  onRefresh: () => void;
  onSelectProject: (projectId: string) => void;
  onSelectAggregatedProject?: (project: AggregatedProject) => void;
  onAddMachine: () => void;
  onOpenScreen?: (machine?: PairedMachine) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  machines,
  activeMachine,
  machineInfo,
  projects,
  aggregatedProjects,
  pendingApprovalsCount = 0,
  onOpenApprovals,
  onOpenAudit,
  onRescan,
  viewMode,
  onToggleViewMode,
  onSelectMachine,
  loading,
  onRefresh,
  onSelectProject,
  onSelectAggregatedProject,
  onAddMachine,
  onOpenScreen
}) => {
  const [filterHealth, setFilterHealth] = useState<HealthStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const countAttention = (viewMode === 'fleet' ? aggregatedProjects : projects)
    .filter((p) => p.health === 'attention').length;
  const countWatch = (viewMode === 'fleet' ? aggregatedProjects : projects)
    .filter((p) => p.health === 'watch').length;
  const countOk = (viewMode === 'fleet' ? aggregatedProjects : projects)
    .filter((p) => p.health === 'ok').length;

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

  const filteredAggregated = aggregatedProjects.filter((p) => {
    if (filterHealth !== 'all' && p.health !== filterHealth) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = p.name.toLowerCase().includes(q);
      const matchRemote = p.remote ? p.remote.toLowerCase().includes(q) : false;
      return matchName || matchRemote;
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
      {/* Fleet / Single Machine Switcher Card */}
      <View style={styles.machineCard}>
        {/* Machine Identity and Mode Controls */}
        <View style={styles.machineTopRow}>
          <View style={styles.machineIdentity}>
            <View style={styles.machineTitleRow}>
              <View style={[styles.statusDot, viewMode === 'fleet' && styles.statusDotFleet]} />
              <Text style={styles.machineName} numberOfLines={1}>
                {viewMode === 'fleet' ? `Fleet (${machines.length} Macs)` : activeMachine?.name || 'Local Machine'}
              </Text>
            </View>
            <Text style={styles.machineDetails} numberOfLines={1}>
              {viewMode === 'fleet'
                ? `${machines.map((m) => m.name).join(', ')}`
                : `${activeMachine?.host || '127.0.0.1'}:${activeMachine?.port || 4317}${machineInfo ? ` · ${machineInfo.platform}/${machineInfo.arch}` : ' · Connected'}`}
            </Text>
          </View>

          <View style={styles.topRightControls}>
            <TouchableOpacity
              style={[styles.modeToggle, viewMode === 'fleet' && styles.modeToggleActive]}
              onPress={() => onToggleViewMode(viewMode === 'fleet' ? 'machine' : 'fleet')}
            >
              <Text style={styles.modeToggleText}>
                {viewMode === 'fleet' ? 'Single Mac' : 'All Macs'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addMachineButton} onPress={onAddMachine}>
              <Text style={styles.addMachineButtonText}>+ Pair</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Action Toolbar: Screen, Audit, Rescan */}
        <View style={styles.actionToolbar}>
          {onOpenScreen && (
            <TouchableOpacity
              style={styles.actionToolbarBtn}
              onPress={() => onOpenScreen(activeMachine || undefined)}
            >
              <Text style={styles.screenBtnText}>🖥 Screen</Text>
            </TouchableOpacity>
          )}
          {onOpenAudit && (
            <TouchableOpacity
              style={styles.actionToolbarBtn}
              onPress={onOpenAudit}
            >
              <Text style={styles.auditBtnText}>📜 Audit</Text>
            </TouchableOpacity>
          )}
          {onRescan && (
            <TouchableOpacity
              style={styles.actionToolbarBtn}
              onPress={onRescan}
            >
              <Text style={styles.rescanBtnText}>⚡ Rescan</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Machine selection pills if multiple machines exist */}
        {viewMode === 'machine' && machines.length > 1 && (
          <View style={styles.machinePillsRow}>
            {machines.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[styles.machinePill, activeMachine?.id === m.id && styles.machinePillActive]}
                onPress={() => onSelectMachine(m.id)}
              >
                <Text style={[styles.machinePillText, activeMachine?.id === m.id && styles.machinePillTextActive]}>
                  {m.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* Pending Approvals Urgent Alert Banner */}
      {pendingApprovalsCount > 0 && (
        <TouchableOpacity
          style={styles.approvalsBanner}
          onPress={onOpenApprovals}
          activeOpacity={0.8}
        >
          <Text style={styles.approvalsBannerIcon}>🛡️</Text>
          <View style={styles.approvalsBannerTextContainer}>
            <Text style={styles.approvalsBannerTitle}>
              {pendingApprovalsCount} Agent Approval{pendingApprovalsCount > 1 ? 's' : ''} Pending
            </Text>
            <Text style={styles.approvalsBannerSubtext}>
              Tap to review requested commands and approve/reject
            </Text>
          </View>
          <Text style={styles.approvalsBannerArrow}>Review →</Text>
        </TouchableOpacity>
      )}

      {/* Health Stats Filter Row */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, filterHealth === 'all' && styles.filterChipActive]}
          onPress={() => setFilterHealth('all')}
        >
          <Text style={[styles.filterChipText, filterHealth === 'all' && styles.filterChipTextActive]}>
            All ({viewMode === 'fleet' ? aggregatedProjects.length : projects.length})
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

      {/* Projects List: Fleet View vs Single Machine View */}
      {viewMode === 'fleet' ? (
        <FlatList
          style={styles.projectsList}
          data={filteredAggregated}
          keyExtractor={(item) => item.identityKey}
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
              onPress={() => onSelectAggregatedProject && onSelectAggregatedProject(item)}
              activeOpacity={0.7}
            >
              <View style={styles.projectHeader}>
                <Text style={styles.projectName}>{item.name}</Text>
                <View style={[styles.healthBadge, getHealthBadgeStyle(item.health)]}>
                  <Text style={[styles.healthBadgeText, getHealthTextStyle(item.health)]}>
                    {(item.health || 'ok').toUpperCase()}
                  </Text>
                </View>
              </View>

              {/* Latest Work Indicator */}
              {item.latestMachine && (
                <View style={styles.latestWorkBanner}>
                  <Text style={styles.latestWorkText}>
                    ★ Latest work on <Text style={styles.boldText}>{item.latestMachine.name}</Text>
                    {item.latestCommit?.date ? ` (${item.latestCommit.date.substring(11, 16)})` : ''}
                  </Text>
                </View>
              )}

              {/* Divergence Alerts */}
              {item.divergenceFlags && item.divergenceFlags.length > 0 && (
                <View style={styles.divergenceAlert}>
                  {item.divergenceFlags.map((df, idx) => (
                    <Text key={idx} style={styles.divergenceText}>
                      ⚠️ {df.label}: {df.evidence}
                    </Text>
                  ))}
                </View>
              )}

              {/* Copies breakdown across Macs */}
              <View style={styles.copiesRow}>
                <Text style={styles.copiesLabel}>Cloned on {item.copies.length} Mac{item.copies.length > 1 ? 's' : ''}:</Text>
                {item.copies.map((copy, cIdx) => (
                  <View key={cIdx} style={styles.copyChip}>
                    <Text style={styles.copyChipText}>
                      {copy.machineName}: {copy.branch || 'HEAD'}
                      {copy.dirtyCount > 0 ? ` (${copy.dirtyCount} dirty)` : ' (clean)'}
                      {copy.behind > 0 ? ` [${copy.behind} behind]` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {loading ? 'Scanning fleet projects...' : 'No fleet projects match current filter'}
              </Text>
            </View>
          }
        />
      ) : (
        <FlatList
          style={styles.projectsList}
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
                    {(item.health || 'ok').toUpperCase()}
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
      )}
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
    paddingVertical: 12,
    paddingTop: Platform.OS === 'ios' ? 48 : (Platform.OS === 'android' ? 36 : 14)
  },
  machineTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  machineIdentity: {
    flex: 1,
    marginRight: 10
  },
  machineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#3fb950',
    marginRight: 8
  },
  statusDotFleet: {
    backgroundColor: '#58a6ff'
  },
  machineName: {
    fontSize: 17,
    fontWeight: '700',
    color: '#f0f6fc'
  },
  machineDetails: {
    fontSize: 12,
    color: '#8b949e',
    marginTop: 2
  },
  topRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  actionToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  actionToolbarBtn: {
    flex: 1,
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center'
  },
  screenBtnText: {
    color: '#d2a8ff',
    fontSize: 12,
    fontWeight: '600'
  },
  auditBtnText: {
    color: '#79c0ff',
    fontSize: 12,
    fontWeight: '600'
  },
  rescanBtnText: {
    color: '#e3b341',
    fontSize: 12,
    fontWeight: '600'
  },
  modeToggle: {
    backgroundColor: '#21262d',
    borderColor: '#388bfd',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  modeToggleActive: {
    backgroundColor: '#1f6feb',
    borderColor: '#58a6ff'
  },
  modeToggleText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600'
  },
  addMachineButton: {
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  addMachineButtonText: {
    color: '#58a6ff',
    fontSize: 12,
    fontWeight: '600'
  },
  projectsList: {
    flex: 1
  },
  approvalsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#37270b',
    borderColor: '#d29922',
    borderBottomWidth: 1,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  approvalsBannerIcon: {
    fontSize: 20,
    marginRight: 10
  },
  approvalsBannerTextContainer: {
    flex: 1
  },
  approvalsBannerTitle: {
    color: '#e3b341',
    fontWeight: '700',
    fontSize: 13
  },
  approvalsBannerSubtext: {
    color: '#8b949e',
    fontSize: 11
  },
  approvalsBannerArrow: {
    color: '#58a6ff',
    fontWeight: '700',
    fontSize: 12
  },
  machinePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10
  },
  machinePill: {
    backgroundColor: '#21262d',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4
  },
  machinePillActive: {
    backgroundColor: '#388bfd'
  },
  machinePillText: {
    color: '#8b949e',
    fontSize: 11,
    fontWeight: '600'
  },
  machinePillTextActive: {
    color: '#ffffff'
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
  latestWorkBanner: {
    backgroundColor: '#102a1b',
    borderColor: '#3fb950',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 4,
    marginBottom: 6
  },
  latestWorkText: {
    color: '#56d364',
    fontSize: 12,
    fontWeight: '500'
  },
  boldText: {
    fontWeight: '700'
  },
  divergenceAlert: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 4,
    padding: 8,
    marginTop: 4,
    marginBottom: 6
  },
  divergenceText: {
    color: '#ff7b72',
    fontSize: 12
  },
  copiesRow: {
    marginTop: 6
  },
  copiesLabel: {
    fontSize: 11,
    color: '#8b949e',
    marginBottom: 4
  },
  copyChip: {
    backgroundColor: '#0d1117',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 4
  },
  copyChipText: {
    fontSize: 11,
    color: '#c9d1d9',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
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

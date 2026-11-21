// mobile/src/services/storage.ts: Machine profile storage abstraction.

import type { PairedMachine } from '../types';

let memoryMachines: PairedMachine[] = [];
let activeMachineId: string | null = null;

export async function loadPairedMachines(): Promise<PairedMachine[]> {
  // If global localStorage or AsyncStorage is available, use it; otherwise fallback to memory
  if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
    try {
      const raw = (globalThis as any).localStorage.getItem('cockpit_paired_machines');
      if (raw) memoryMachines = JSON.parse(raw);
    } catch {
      // ignore storage access errors
    }
  }
  return [...memoryMachines];
}

export async function savePairedMachine(machine: PairedMachine): Promise<void> {
  const existingIdx = memoryMachines.findIndex((m) => m.id === machine.id);
  if (existingIdx >= 0) {
    memoryMachines[existingIdx] = machine;
  } else {
    memoryMachines.push(machine);
  }

  if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
    try {
      (globalThis as any).localStorage.setItem('cockpit_paired_machines', JSON.stringify(memoryMachines));
    } catch {
      // ignore
    }
  }

  if (!activeMachineId) {
    activeMachineId = machine.id;
  }
}

export async function removePairedMachine(id: string): Promise<void> {
  memoryMachines = memoryMachines.filter((m) => m.id !== id);
  if (activeMachineId === id) {
    activeMachineId = memoryMachines[0]?.id || null;
  }
  if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
    try {
      (globalThis as any).localStorage.setItem('cockpit_paired_machines', JSON.stringify(memoryMachines));
    } catch {
      // ignore
    }
  }
}

export function getActiveMachineId(): string | null {
  return activeMachineId || memoryMachines[0]?.id || null;
}

export function setActiveMachineId(id: string): void {
  activeMachineId = id;
}

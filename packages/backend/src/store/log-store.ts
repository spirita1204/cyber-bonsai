/**
 * LogStore — in-memory log event storage
 * Requirements: 5.2, 5.3, 5.4, 8.3
 */

import type { LogEvent } from '../types';

export interface StoredLogEvent extends LogEvent {
  classification: 'Normal' | 'Anomaly' | 'Attack';
  energyUnit: number;
}

export class LogStore {
  private store = new Map<string, StoredLogEvent[]>();

  addLog(bonsaiId: string, log: StoredLogEvent): void {
    if (!this.store.has(bonsaiId)) this.store.set(bonsaiId, []);
    this.store.get(bonsaiId)!.push(log);
  }

  getLogs(bonsaiId: string): StoredLogEvent[] {
    return [...(this.store.get(bonsaiId) ?? [])];
  }

  clearAll(): void {
    this.store.clear();
  }
}

export const logStore = new LogStore();

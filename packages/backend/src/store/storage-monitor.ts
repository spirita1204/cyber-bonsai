/**
 * StorageMonitor — tracks storage usage and pauses log ingestion when full
 * Requirements: 8.5, 8.6, 8.7
 */

export class StorageMonitor {
  private _paused = false;
  private _usagePercent = 0;
  private readonly _onAdminAlert?: (msg: string) => void;

  constructor(onAdminAlert?: (msg: string) => void) {
    this._onAdminAlert = onAdminAlert;
  }

  checkStorageUsage(usagePercent: number): void {
    this._usagePercent = usagePercent;

    if (usagePercent > 90) {
      this._paused = true;
    } else if (usagePercent < 70 && this._paused) {
      this._paused = false;
      this._onAdminAlert?.('Storage recovered: usage dropped below 70%');
    }

    if (usagePercent > 80) {
      this._onAdminAlert?.(`Storage warning: usage at ${usagePercent}%`);
    }
  }

  isPaused(): boolean {
    return this._paused;
  }

  getUsagePercent(): number {
    return this._usagePercent;
  }
}

export const storageMonitor = new StorageMonitor();

/**
 * BonsaiRenderer — 2D Canvas layered renderer for the Cyber Bonsai.
 * Implements a 7-layer compositing architecture.
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7
 */

import {
  GrowthStage,
  getNeonOpacity,
  getGlowIntensity,
} from './visual-mapping';

export type { GrowthStage };

/**
 * Summary of a log event shown in the Tooltip.
 * Requirements: 4.7
 */
export interface LogEventSummary {
  id: string;
  timestamp: Date;
  sourceIp: string;
  eventType: string;
  severity: number;
  classification: 'Normal' | 'Anomaly' | 'Attack';
}

export interface BonsaiState {
  id: string;
  name: string;
  vitality: number;
  growthStage: GrowthStage;
  isDead: boolean;
  createdAt: Date;
  vitality0Since: Date | null;
  accumulatedPositiveEnergy: number;
  accumulatedNegativeEnergy: number;
  /** Recent log events used for Tooltip display (Requirements: 4.7) */
  recentLogs?: LogEventSummary[];
}

type LayerName =
  | 'background'
  | 'circuit'
  | 'trunk'
  | 'leaves'
  | 'particle'
  | 'animation'
  | 'ui';

const LAYER_ORDER: LayerName[] = [
  'background',
  'circuit',
  'trunk',
  'leaves',
  'particle',
  'animation',
  'ui',
];

/** Duration of attack animation in ms */
const ATTACK_ANIMATION_DURATION_MS = 3000;

export class BonsaiRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private state: BonsaiState | null = null;
  private layers: Map<LayerName, HTMLCanvasElement> = new Map();
  private animFrameId: number | null = null;
  private tooltipVisible = false;
  private tooltipPosition: { x: number; y: number } | null = null;
  private attackAnimationEnd: number | null = null;

  // ─── Public API ───────────────────────────────────────────────────────────

  /**
   * Mount renderer onto the given canvas element and start the render loop.
   * Creates 7 offscreen layer canvases.
   * Requirements: 4.1, 4.6
   */
  mount(canvas: HTMLCanvasElement, bonsaiId: string): void {
    this.canvas = canvas;
    void bonsaiId; // stored externally; renderer is stateless about bonsaiId

    // Create offscreen layer canvases
    this.layers.clear();
    for (const name of LAYER_ORDER) {
      const layer = document.createElement('canvas');
      layer.width = canvas.width;
      layer.height = canvas.height;
      this.layers.set(name, layer);
    }

    // Start rAF loop
    this._startLoop();
  }

  /**
   * Update bonsai state (called on WebSocket push).
   * Requirements: 4.1
   */
  updateState(state: BonsaiState): void {
    this.state = state;
  }

  /**
   * Trigger 3-second attack animation.
   * If a new Attack_Event arrives while animation is running, restart the timer.
   * Requirements: 4.3
   */
  triggerAttackAnimation(): void {
    this.attackAnimationEnd = Date.now() + ATTACK_ANIMATION_DURATION_MS;
  }

  /**
   * Show tooltip at the given canvas position.
   * Requirements: 4.7
   */
  showTooltip(position: { x: number; y: number }): void {
    this.tooltipVisible = true;
    this.tooltipPosition = position;
  }

  /**
   * Hide tooltip.
   * Requirements: 4.7
   */
  hideTooltip(): void {
    this.tooltipVisible = false;
    this.tooltipPosition = null;
  }

  /**
   * Destroy renderer: cancel the rAF loop and clear layers.
   * Requirements: 4.6
   */
  destroy(): void {
    this._stopLoop();
    this.layers.clear();
    this.canvas = null;
    this.state = null;
    this.tooltipVisible = false;
    this.tooltipPosition = null;
    this.attackAnimationEnd = null;
  }

  // ─── Static helpers ───────────────────────────────────────────────────────

  /**
   * Returns the number of log entries to display in the Tooltip: min(k, 5).
   * k is the length of state.recentLogs (0 if absent).
   * Requirements: 4.7
   */
  static getTooltipLogCount(state: BonsaiState): number {
    return Math.min(state.recentLogs?.length ?? 0, 5);
  }

  // ─── Inspection helpers (for testing only) ───────────────────────────────

  isMounted(): boolean {
    return this.canvas !== null;
  }

  getLayerNames(): LayerName[] {
    return Array.from(this.layers.keys());
  }

  getState(): BonsaiState | null {
    return this.state;
  }

  isTooltipVisible(): boolean {
    return this.tooltipVisible;
  }

  isAttackAnimationActive(): boolean {
    if (this.attackAnimationEnd === null) return false;
    return Date.now() < this.attackAnimationEnd;
  }

  // ─── Private rendering ────────────────────────────────────────────────────

  private _startLoop(): void {
    const loop = () => {
      this._renderFrame();
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  private _stopLoop(): void {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  /**
   * Render one frame:
   * 1. Draw each layer's content into its offscreen canvas.
   * 2. Composite all layers onto the main canvas in order.
   */
  private _renderFrame(): void {
    if (!this.canvas) return;

    const mainCtx = this.canvas.getContext('2d');
    if (!mainCtx) return;

    const vitality = this.state?.vitality ?? 50;
    const growthStage = this.state?.growthStage ?? 'Seedling';
    const attackActive = this.isAttackAnimationActive();
    const W = this.canvas.width;
    const H = this.canvas.height;
    const now = Date.now();

    // Neon color based on vitality: green=healthy, yellow=warning, red=danger
    const neonColor = vitality > 60 ? '0,255,136' : vitality >= 30 ? '255,200,0' : '255,60,60';
    const opacity = getNeonOpacity(vitality);
    const glow = getGlowIntensity(vitality);

    // ── 1. Background ─────────────────────────────────────────────────────
    const bgLayer = this.layers.get('background');
    if (bgLayer) {
      const ctx = bgLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        // Gradient background
        const grad = ctx.createRadialGradient(W / 2, H * 0.7, 10, W / 2, H / 2, H * 0.7);
        grad.addColorStop(0, `rgba(${neonColor},0.08)`);
        grad.addColorStop(1, '#0a0a0f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        // Grid lines
        ctx.strokeStyle = `rgba(${neonColor},0.05)`;
        ctx.lineWidth = 0.5;
        for (let x = 0; x < W; x += 30) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        }
        for (let y = 0; y < H; y += 30) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        }
      }
    }

    // ── 2. Circuit overlay ─────────────────────────────────────────────────
    const circuitLayer = this.layers.get('circuit');
    if (circuitLayer) {
      const ctx = circuitLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        ctx.globalAlpha = opacity * 0.4;
        ctx.strokeStyle = `rgba(${neonColor},${glow})`;
        ctx.lineWidth = 1;
        // Circuit trace pattern around the bonsai
        const traces = [
          [[W*0.1, H*0.9], [W*0.1, H*0.6], [W*0.25, H*0.6]],
          [[W*0.9, H*0.9], [W*0.9, H*0.6], [W*0.75, H*0.6]],
          [[W*0.05, H*0.5], [W*0.2, H*0.5], [W*0.2, H*0.3]],
          [[W*0.95, H*0.5], [W*0.8, H*0.5], [W*0.8, H*0.3]],
        ];
        for (const trace of traces) {
          ctx.beginPath();
          ctx.moveTo(trace[0][0], trace[0][1]);
          for (let i = 1; i < trace.length; i++) ctx.lineTo(trace[i][0], trace[i][1]);
          ctx.stroke();
          // Node dots
          const last = trace[trace.length - 1];
          ctx.beginPath();
          ctx.arc(last[0], last[1], 3, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${neonColor},${glow})`;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

    // ── 3. Trunk & branches ────────────────────────────────────────────────
    const trunkLayer = this.layers.get('trunk');
    if (trunkLayer) {
      const ctx = trunkLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = `rgba(${neonColor},${Math.max(0.3, opacity)})`;
        ctx.lineWidth = growthStage === 'Withering' ? 1.5 : growthStage === 'Mature' ? 4 : 2.5;
        ctx.shadowColor = `rgba(${neonColor},0.6)`;
        ctx.shadowBlur = glow * 12;

        const cx = W / 2;
        const base = H * 0.88;
        const trunkH = growthStage === 'Seedling' ? H * 0.25
          : growthStage === 'Growing' ? H * 0.38
          : growthStage === 'Mature' ? H * 0.45
          : H * 0.3; // Withering

        // Main trunk
        ctx.beginPath();
        ctx.moveTo(cx, base);
        ctx.bezierCurveTo(cx - 5, base - trunkH * 0.5, cx + 5, base - trunkH * 0.7, cx, base - trunkH);
        ctx.stroke();

        // Branches — more for mature, drooping for withering
        if (growthStage !== 'Seedling') {
          const branchCount = growthStage === 'Mature' ? 4 : growthStage === 'Growing' ? 3 : 2;
          for (let i = 0; i < branchCount; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            const yPos = base - trunkH * (0.4 + i * 0.15);
            const droop = growthStage === 'Withering' ? 0.4 : -0.1;
            ctx.beginPath();
            ctx.moveTo(cx, yPos);
            const bLen = W * (0.2 - i * 0.02);
            ctx.bezierCurveTo(
              cx + side * bLen * 0.4, yPos - 10,
              cx + side * bLen * 0.8, yPos + H * droop * 0.3,
              cx + side * bLen, yPos + H * droop * 0.5,
            );
            ctx.stroke();
          }
        }
        ctx.shadowBlur = 0;
      }
    }

    // ── 4. Leaves ─────────────────────────────────────────────────────────
    const leavesLayer = this.layers.get('leaves');
    if (leavesLayer) {
      const ctx = leavesLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        const leafDensity = growthStage === 'Mature' ? 18
          : growthStage === 'Growing' ? 10
          : growthStage === 'Seedling' ? 4
          : 5; // Withering

        const cx = W / 2;
        const cy = growthStage === 'Withering' ? H * 0.55 : H * 0.38;
        const radius = growthStage === 'Mature' ? W * 0.32
          : growthStage === 'Growing' ? W * 0.22
          : growthStage === 'Seedling' ? W * 0.12
          : W * 0.18;

        ctx.fillStyle = `rgba(${neonColor},${opacity * 0.7})`;
        ctx.shadowColor = `rgba(${neonColor},0.5)`;
        ctx.shadowBlur = 8;

        for (let i = 0; i < leafDensity; i++) {
          const angle = (i / leafDensity) * Math.PI * 2 + now / 8000;
          const r = radius * (0.5 + Math.random() * 0.5);
          const droopY = growthStage === 'Withering' ? Math.abs(Math.sin(angle)) * 20 : 0;
          const lx = cx + Math.cos(angle) * r;
          const ly = cy + Math.sin(angle) * r * 0.6 + droopY;
          const size = growthStage === 'Mature' ? 5 : growthStage === 'Growing' ? 4 : 3;
          ctx.beginPath();
          ctx.ellipse(lx, ly, size * 1.5, size, angle, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.shadowBlur = 0;
      }
    }

    // ── 5. Particles (Mature only) ─────────────────────────────────────────
    const particleLayer = this.layers.get('particle');
    if (particleLayer) {
      const ctx = particleLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        if (growthStage === 'Mature') {
          for (let i = 0; i < 12; i++) {
            const t = (now / 2000 + i * 0.5) % 1;
            const angle = (i / 12) * Math.PI * 2;
            const r = W * 0.38 * t;
            const px = W / 2 + Math.cos(angle) * r;
            const py = H * 0.4 + Math.sin(angle) * r * 0.5;
            const alpha = (1 - t) * 0.8;
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${neonColor},${alpha})`;
            ctx.fill();
          }
        }
      }
    }

    // ── 6. Attack animation ────────────────────────────────────────────────
    const animLayer = this.layers.get('animation');
    if (animLayer) {
      const ctx = animLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        if (attackActive) {
          const elapsed = this.attackAnimationEnd! - now;
          const t = elapsed / ATTACK_ANIMATION_DURATION_MS;
          const pulse = Math.abs(Math.sin(t * Math.PI * 8));
          ctx.fillStyle = `rgba(255,0,0,${pulse * 0.35})`;
          ctx.fillRect(0, 0, W, H);
          // Red border flash
          ctx.strokeStyle = `rgba(255,50,50,${pulse * 0.9})`;
          ctx.lineWidth = 4;
          ctx.strokeRect(2, 2, W - 4, H - 4);
        }
      }
    }

    // ── 7. UI / Tooltip ────────────────────────────────────────────────────
    const uiLayer = this.layers.get('ui');
    if (uiLayer) {
      const ctx = uiLayer.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);

        // Vitality gauge bar at bottom
        const barW = W * 0.7;
        const barX = (W - barW) / 2;
        const barY = H * 0.92;
        ctx.fillStyle = '#1a1a2e';
        ctx.fillRect(barX, barY, barW, 8);
        ctx.fillStyle = `rgba(${neonColor},0.9)`;
        ctx.fillRect(barX, barY, barW * (vitality / 100), 8);
        ctx.fillStyle = `rgba(${neonColor},0.6)`;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`V: ${vitality}%`, W / 2, barY - 4);
        ctx.textAlign = 'left';

        if (this.tooltipVisible && this.tooltipPosition && this.state) {
          this._drawTooltip(ctx, this.tooltipPosition, this.state);
        }
      }
    }

    // ── Composite ──────────────────────────────────────────────────────────
    mainCtx.clearRect(0, 0, W, H);
    for (const name of LAYER_ORDER) {
      const layer = this.layers.get(name);
      if (layer) mainCtx.drawImage(layer, 0, 0);
    }
  }

  private _drawTooltip(
    ctx: CanvasRenderingContext2D,
    position: { x: number; y: number },
    state: BonsaiState
  ): void {
    const pad = 8;
    const lineH = 16;
    const x = position.x + 10;
    const y = position.y + 10;

    // ── Calculate log entries to show ────────────────────────────────────────
    const k = state.recentLogs?.length ?? 0;
    const logCount = Math.min(k, 5);
    // When k >= 5, take the last 5 entries (most recent); when k < 5, take all
    const logsToShow = logCount > 0
      ? (state.recentLogs ?? []).slice(-logCount)
      : [];

    // ── Determine box height ─────────────────────────────────────────────────
    // 2 base lines (Vitality + Stage) + optional label line + log lines
    const labelLine = k < 5 && k > 0 ? 1 : 0;
    const totalLines = 2 + labelLine + logCount;
    const boxW = 220;
    const boxH = pad * 2 + totalLines * lineH;

    // ── Background box ───────────────────────────────────────────────────────
    ctx.fillStyle = 'rgba(10, 10, 20, 0.85)';
    ctx.strokeStyle = '#00ffcc';
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, boxW, boxH);
    ctx.strokeRect(x, y, boxW, boxH);

    ctx.fillStyle = '#00ffcc';
    ctx.font = '12px monospace';

    let lineY = y + pad + 12;

    // ── Vitality & Growth_Stage ───────────────────────────────────────────────
    ctx.fillText(`Vitality: ${state.vitality}`, x + pad, lineY);
    lineY += lineH;
    ctx.fillText(`Stage: ${state.growthStage}`, x + pad, lineY);
    lineY += lineH;

    // ── Log entries label (only when k < 5 and k > 0) ─────────────────────────
    if (k < 5 && k > 0) {
      ctx.fillStyle = '#00ccaa';
      ctx.fillText(`最近 ${k} 筆`, x + pad, lineY);
      lineY += lineH;
      ctx.fillStyle = '#00ffcc';
    }

    // ── Log entries ───────────────────────────────────────────────────────────
    for (const log of logsToShow) {
      const ts = log.timestamp instanceof Date
        ? log.timestamp.toISOString().slice(11, 19)
        : String(log.timestamp).slice(11, 19);
      const text = `${ts} ${log.classification} s${log.severity}`;
      ctx.fillText(text, x + pad, lineY);
      lineY += lineH;
    }
  }
}

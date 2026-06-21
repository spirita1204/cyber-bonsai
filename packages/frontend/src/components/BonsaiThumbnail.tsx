/**
 * BonsaiThumbnail — shows a single bonsai in the overview grid.
 * Requirements: 7.1, 7.4, 7.5, 7.6
 */
import React, { useEffect, useRef } from 'react';
import { BonsaiSummary } from '../api/client';
import { BonsaiRenderer } from '../renderer/BonsaiRenderer';

interface Props {
  bonsai: BonsaiSummary;
  onSelect: () => void;
  onDelete: () => void;
}

/** Returns the border color based on vitality. Requirements: 7.4 */
function vitalityBorderColor(vitality: number): string {
  if (vitality > 60) return '#00ff88';
  if (vitality >= 30) return '#ffcc00';
  return '#ff4444';
}

/** Returns human-readable label for growth stage */
function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    Seedling: '幼苗',
    Growing: '成長',
    Mature: '成熟',
    Withering: '衰老',
  };
  return labels[stage] ?? stage;
}

export function BonsaiThumbnail({ bonsai, onSelect, onDelete }: Props) {
  const borderColor = vitalityBorderColor(bonsai.vitality);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<BonsaiRenderer | null>(null);

  // Initialize mini renderer for thumbnail
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BonsaiRenderer();
    renderer.mount(canvas, bonsai.id);
    renderer.updateState({
      id: bonsai.id,
      name: bonsai.name,
      vitality: bonsai.vitality,
      growthStage: bonsai.growthStage,
      isDead: bonsai.isDead,
      createdAt: new Date(bonsai.createdAt),
      vitality0Since: null,
      accumulatedPositiveEnergy: 0,
      accumulatedNegativeEnergy: 0,
    });
    rendererRef.current = renderer;

    return () => {
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [bonsai.id]);

  // Update renderer when bonsai state changes
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.updateState({
        id: bonsai.id,
        name: bonsai.name,
        vitality: bonsai.vitality,
        growthStage: bonsai.growthStage,
        isDead: bonsai.isDead,
        createdAt: new Date(bonsai.createdAt),
        vitality0Since: null,
        accumulatedPositiveEnergy: 0,
        accumulatedNegativeEnergy: 0,
      });
    }
  }, [bonsai.vitality, bonsai.growthStage, bonsai.isDead]);

  function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    if (window.confirm(`確定要刪除「${bonsai.name}」嗎？此操作無法復原。`)) {
      onDelete();
    }
  }

  return (
    <div
      onClick={onSelect}
      style={{
        border: `2px solid ${borderColor}`,
        borderRadius: 8,
        padding: 12,
        cursor: 'pointer',
        background: '#111118',
        position: 'relative',
        minWidth: 140,
        userSelect: 'none',
        boxShadow: `0 0 8px ${borderColor}44`,
        transition: 'box-shadow 0.2s',
      }}
      role="button"
      aria-label={`Bonsai ${bonsai.name}`}
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
    >
      {/* Mini BonsaiRenderer canvas */}
      <canvas
        ref={canvasRef}
        width={120}
        height={90}
        style={{
          display: 'block',
          margin: '0 auto 8px',
          background: '#0a0a0f',
          borderRadius: 4,
          border: `1px solid ${borderColor}33`,
          width: '100%',
          height: 90,
        }}
        aria-label="Bonsai preview"
      />

      <div style={{ fontSize: 13, fontWeight: 'bold', color: '#00ffcc', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {bonsai.name}
      </div>
      <div style={{ fontSize: 12, color: '#aaa' }}>
        活力: <span style={{ color: borderColor }}>{bonsai.vitality}</span>
      </div>
      <div style={{ fontSize: 12, color: '#aaa' }}>
        階段: <span style={{ color: '#00ccff' }}>{stageLabel(bonsai.growthStage)}</span>
      </div>
      {bonsai.isDead && (
        <div style={{ fontSize: 11, color: '#ff4444', marginTop: 2 }}>⚠ 枯萎</div>
      )}

      <button
        onClick={handleDelete}
        style={{
          position: 'absolute',
          top: 6,
          right: 6,
          background: 'transparent',
          border: '1px solid #ff444488',
          borderRadius: 4,
          color: '#ff4444',
          cursor: 'pointer',
          fontSize: 11,
          padding: '1px 5px',
          lineHeight: '16px',
        }}
        aria-label={`刪除 ${bonsai.name}`}
      >
        ✕
      </button>
    </div>
  );
}

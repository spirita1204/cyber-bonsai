/**
 * Unit tests for BonsaiThumbnail component.
 * Requirements: 7.1, 7.4, 7.5, 7.6
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BonsaiThumbnail } from './BonsaiThumbnail';
import type { BonsaiSummary } from '../api/client';

function makeBonsai(overrides: Partial<BonsaiSummary> = {}): BonsaiSummary {
  return {
    id: 'test-id-1',
    name: 'Test Bonsai',
    vitality: 75,
    growthStage: 'Mature',
    isDead: false,
    createdAt: new Date().toISOString(),
    archivedAt: null,
    ...overrides,
  };
}

describe('BonsaiThumbnail', () => {
  const onSelect = vi.fn();
  const onDelete = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset window.confirm mock
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('renders bonsai name', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai()} onSelect={onSelect} onDelete={onDelete} />);
    expect(screen.getByText('Test Bonsai')).toBeTruthy();
  });

  it('renders vitality value', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai({ vitality: 75 })} onSelect={onSelect} onDelete={onDelete} />);
    expect(screen.getByText('75')).toBeTruthy();
  });

  it('renders growth stage label in Chinese', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai({ growthStage: 'Mature' })} onSelect={onSelect} onDelete={onDelete} />);
    expect(screen.getByText('成熟')).toBeTruthy();
  });

  it('calls onSelect when clicked', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai()} onSelect={onSelect} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bonsai Test Bonsai' }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('calls onDelete after confirm dialog is accepted', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai()} onSelect={onSelect} onDelete={onDelete} />);
    const deleteBtn = screen.getByRole('button', { name: '刪除 Test Bonsai' });
    fireEvent.click(deleteBtn);
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('does NOT call onDelete if confirm is cancelled', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<BonsaiThumbnail bonsai={makeBonsai()} onSelect={onSelect} onDelete={onDelete} />);
    const deleteBtn = screen.getByRole('button', { name: '刪除 Test Bonsai' });
    fireEvent.click(deleteBtn);
    expect(onDelete).not.toHaveBeenCalled();
  });

  describe('border color based on vitality', () => {
    it('uses green border when vitality > 60', () => {
      const { container } = render(
        <BonsaiThumbnail bonsai={makeBonsai({ vitality: 61 })} onSelect={onSelect} onDelete={onDelete} />
      );
      const card = container.firstChild as HTMLElement;
      const border = card.style.borderColor;
      expect(border === '#00ff88' || border === 'rgb(0, 255, 136)').toBe(true);
    });

    it('uses yellow border when vitality is 30–60', () => {
      const { container } = render(
        <BonsaiThumbnail bonsai={makeBonsai({ vitality: 45 })} onSelect={onSelect} onDelete={onDelete} />
      );
      const card = container.firstChild as HTMLElement;
      const border = card.style.borderColor;
      expect(border === '#ffcc00' || border === 'rgb(255, 204, 0)').toBe(true);
    });

    it('uses red border when vitality < 30', () => {
      const { container } = render(
        <BonsaiThumbnail bonsai={makeBonsai({ vitality: 29 })} onSelect={onSelect} onDelete={onDelete} />
      );
      const card = container.firstChild as HTMLElement;
      const border = card.style.borderColor;
      expect(border === '#ff4444' || border === 'rgb(255, 68, 68)').toBe(true);
    });

    it('uses yellow border at vitality boundary 30', () => {
      const { container } = render(
        <BonsaiThumbnail bonsai={makeBonsai({ vitality: 30 })} onSelect={onSelect} onDelete={onDelete} />
      );
      const card = container.firstChild as HTMLElement;
      const border = card.style.borderColor;
      expect(border === '#ffcc00' || border === 'rgb(255, 204, 0)').toBe(true);
    });

    it('uses green border at vitality boundary 61', () => {
      const { container } = render(
        <BonsaiThumbnail bonsai={makeBonsai({ vitality: 61 })} onSelect={onSelect} onDelete={onDelete} />
      );
      const card = container.firstChild as HTMLElement;
      const border = card.style.borderColor;
      expect(border === '#00ff88' || border === 'rgb(0, 255, 136)').toBe(true);
    });
  });

  it('shows dead indicator when bonsai is dead', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai({ isDead: true })} onSelect={onSelect} onDelete={onDelete} />);
    expect(screen.getByText(/枯萎/)).toBeTruthy();
  });

  it('does not show dead indicator when bonsai is alive', () => {
    render(<BonsaiThumbnail bonsai={makeBonsai({ isDead: false })} onSelect={onSelect} onDelete={onDelete} />);
    expect(screen.queryByText(/枯萎/)).toBeNull();
  });
});

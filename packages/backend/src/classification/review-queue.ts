/**
 * ReviewQueue — 待人工審查佇列（In-Memory，容量 1000，FIFO 淘汰）
 *
 * 當 Log_Classifier 的分類信心分數低於 0.6 時，
 * 對應的 ClassifiedEvent 應加入此佇列供人工審查。
 *
 * - 容量上限：1000 筆
 * - 超出容量時以 FIFO 方式淘汰最舊的項目
 * - 符合需求 2.6
 */

import { ReviewQueueItem } from '../types/index';

/** 待審查佇列最大容量 */
const REVIEW_QUEUE_CAPACITY = 1000;

/**
 * 待人工審查佇列
 *
 * 使用陣列實作 FIFO 佇列，超出容量時自動淘汰最舊項目（shift）。
 */
export class ReviewQueue {
  private readonly items: ReviewQueueItem[] = [];
  private readonly capacity: number;

  /**
   * @param capacity 佇列容量上限，預設為 1000
   */
  constructor(capacity: number = REVIEW_QUEUE_CAPACITY) {
    this.capacity = capacity;
  }

  /**
   * 將項目加入佇列尾端。
   * 若佇列已達容量上限，先以 FIFO 方式淘汰最舊項目再加入。
   *
   * @param item 待加入的審查項目
   */
  enqueue(item: ReviewQueueItem): void {
    if (this.items.length >= this.capacity) {
      // FIFO 淘汰：移除最舊（最前面）的項目
      this.items.shift();
    }
    this.items.push(item);
  }

  /**
   * 取出並移除佇列中最舊的項目（FIFO）。
   *
   * @returns 最舊的 ReviewQueueItem，若佇列為空則回傳 undefined
   */
  dequeue(): ReviewQueueItem | undefined {
    return this.items.shift();
  }

  /**
   * 回傳目前佇列中的項目數量。
   */
  size(): number {
    return this.items.length;
  }

  /**
   * 回傳佇列中所有項目（最舊優先），不移除任何項目。
   *
   * @returns 所有 ReviewQueueItem 的淺複製陣列
   */
  getAll(): ReviewQueueItem[] {
    return [...this.items];
  }
}

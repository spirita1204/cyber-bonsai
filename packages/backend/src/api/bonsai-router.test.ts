/**
 * bonsai-router.test.ts
 *
 * Integration tests for Bonsai CRUD REST API using supertest.
 * Tests cover: list, create, limit, delete, 404.
 *
 * Requirements: 7.1, 7.3, 7.5, 7.6
 */

import request from 'supertest';
import express from 'express';
import { bonsaiRouter, setBonsaiStore } from './bonsai-router';
import { BonsaiStore } from '../store/bonsai-store';

// Build a fresh Express app that mirrors src/index.ts setup
function buildApp(store?: BonsaiStore) {
  if (store) {
    setBonsaiStore(store);
  }
  const app = express();
  app.use(express.json());
  app.use('/api', bonsaiRouter);
  return app;
}

describe('GET /api/bonsai', () => {
  beforeEach(() => {
    // Reset to fresh store before each test
    setBonsaiStore(new BonsaiStore());
  });

  it('returns empty array when no bonsais exist', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/bonsai');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('POST /api/bonsai', () => {
  beforeEach(() => {
    setBonsaiStore(new BonsaiStore());
  });

  it('creates a bonsai with vitality=50 and growthStage=Seedling', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/bonsai')
      .send({ name: 'TestBonsai' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'TestBonsai',
      vitality: 50,
      growthStage: 'Seedling',
      isDead: false,
    });
    expect(typeof res.body.id).toBe('string');
    expect(res.body.id).toBeTruthy();
  });

  it('returns 409 when creating the 21st bonsai (limit exceeded)', async () => {
    const app = buildApp();

    // Create 20 bonsais
    for (let i = 1; i <= 20; i++) {
      const res = await request(app)
        .post('/api/bonsai')
        .send({ name: `Bonsai${i}` });
      expect(res.status).toBe(201);
    }

    // The 21st should be rejected
    const res = await request(app)
      .post('/api/bonsai')
      .send({ name: 'Bonsai21' });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BONSAI_LIMIT_EXCEEDED');
  });
});

describe('DELETE /api/bonsai/:id', () => {
  beforeEach(() => {
    setBonsaiStore(new BonsaiStore());
  });

  it('returns 204 and bonsai is removed from GET list', async () => {
    const app = buildApp();

    // Create a bonsai
    const createRes = await request(app)
      .post('/api/bonsai')
      .send({ name: 'ToDelete' });
    expect(createRes.status).toBe(201);
    const id: string = createRes.body.id as string;

    // Verify it appears in the list
    const listBefore = await request(app).get('/api/bonsai');
    expect(listBefore.body).toHaveLength(1);

    // Delete it
    const deleteRes = await request(app).delete(`/api/bonsai/${id}`);
    expect(deleteRes.status).toBe(204);

    // Verify it no longer appears in the list
    const listAfter = await request(app).get('/api/bonsai');
    expect(listAfter.body).toHaveLength(0);
  });

  it('returns 404 when deleting an unknown id', async () => {
    const app = buildApp();
    const res = await request(app).delete('/api/bonsai/non-existent-id');

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('BONSAI_NOT_FOUND');
  });
});

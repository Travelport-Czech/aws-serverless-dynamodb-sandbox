import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import * as itemRepository from '@app/database/taskRepository';
import { taskDatabaseSchema } from '@app/schemas/taskDatabaseSchema';
import { addTask } from './addTask';

vi.mock('@app/database/taskRepository', () => ({
  addTask: vi.fn(),
}));

const request = (body: unknown) =>
  addTask(
    {
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
      httpMethod: 'POST',
      path: '/task',
      isBase64Encoded: false,
      requestContext: { authorizer: { principalId: 'test-access' } },
    } as unknown as APIGatewayProxyEvent,
    {} as Context,
  );

describe('POST /task validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test.each([
    [
      {},
      {
        code: 'invalid_type',
        expected: 'string',
        received: 'undefined',
        path: ['description'],
        message: 'Required',
      },
    ],
    [
      { description: 10 },
      {
        code: 'invalid_type',
        expected: 'string',
        received: 'number',
        path: ['description'],
        message: 'Expected string, received number',
      },
    ],
    [
      null,
      {
        code: 'invalid_type',
        expected: 'object',
        received: 'null',
        path: [],
        message: 'Expected object, received null',
      },
    ],
    [
      { description: [] },
      {
        code: 'invalid_type',
        expected: 'string',
        received: 'array',
        path: ['description'],
        message: 'Expected string, received array',
      },
    ],
    [
      { description: { length: { toString: 0, valueOf: 0 } } },
      {
        code: 'invalid_type',
        expected: 'string',
        received: 'object',
        path: ['description'],
        message: 'Expected string, received object',
      },
    ],
    [
      { description: '' },
      {
        code: 'too_small',
        minimum: 1,
        type: 'string',
        inclusive: true,
        exact: false,
        message: 'String must contain at least 1 character(s)',
        path: ['description'],
      },
    ],
    [
      { description: 'x'.repeat(1001) },
      {
        code: 'too_big',
        maximum: 1000,
        type: 'string',
        inclusive: true,
        exact: false,
        message: 'String must contain at most 1000 character(s)',
        path: ['description'],
      },
    ],
    [
      { description: '😀'.repeat(501) },
      {
        code: 'too_big',
        maximum: 1000,
        type: 'string',
        inclusive: true,
        exact: false,
        message: 'String must contain at most 1000 character(s)',
        path: ['description'],
      },
    ],
    [
      { description: 'task', extra: 'unexpected' },
      {
        code: 'unrecognized_keys',
        keys: ['extra'],
        path: [],
        message: "Unrecognized key(s) in object: 'extra'",
      },
    ],
  ])(
    'returns the established 422 response for invalid input %#',
    async (body, issue) => {
      const response = await request(body);

      expect(response.statusCode).toBe(422);
      expect(JSON.parse(response.body)).toEqual([issue]);
      expect(itemRepository.addTask).not.toHaveBeenCalled();
    },
  );

  test.each(['x', 'x'.repeat(1000), '😀'.repeat(500)])(
    'accepts a description at the length boundary %#',
    async (description) => {
      const response = await request({ description });

      expect(response.statusCode).toBe(201);
      const task = taskDatabaseSchema.parse(JSON.parse(response.body).data);
      expect(task.attributes.description).toBe(description);
      expect(itemRepository.addTask).toHaveBeenCalledExactlyOnceWith(
        'test-access',
        task,
      );
    },
  );

  test('validates existing database records with strict nested attributes', () => {
    const task = {
      type: 'Task',
      id: 'existing-id',
      created: '2025-01-01T00:00:00.000Z',
      attributes: { description: 'existing task' },
    };

    expect(taskDatabaseSchema.parse(task)).toEqual(task);
    expect(
      taskDatabaseSchema.safeParse({
        ...task,
        attributes: { ...task.attributes, extra: true },
      }).success,
    ).toBe(false);
  });
});

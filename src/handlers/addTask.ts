import { randomUUID } from 'node:crypto';

import { createApiResponse } from '@app/utils/createApiResponse';
import * as itemRepository from '@app/database/taskRepository';
import type {
  APIGatewayProxyEvent,
  APIGatewayProxyHandler,
  APIGatewayProxyResult,
} from 'aws-lambda';
import middy from '@middy/core';
import { z } from 'zod';
import { defaultMiddlewares } from '@app/handlers/defaultMiddlewares';
import { TaskDatabase } from '@app/schemas/taskDatabaseSchema';

const inputSchema = z.strictObject({
  description: z.string().superRefine((value, context) => {
    // Measure the established limit in JavaScript UTF-16 code units.
    if (value.length < 1) {
      context.addIssue({
        code: 'too_small',
        origin: 'string',
        minimum: 1,
        inclusive: true,
      });
    }
    if (value.length > 1000) {
      context.addIssue({
        code: 'too_big',
        origin: 'string',
        maximum: 1000,
        inclusive: true,
      });
    }
  }),
});

// Keep the public validation response compatible with the original API.
const formatInputIssue = (issue: z.ZodIssue) => {
  const { code, path, input } = issue;

  switch (code) {
    case 'invalid_type': {
      const received =
        input === null ? 'null' : Array.isArray(input) ? 'array' : typeof input;
      return {
        code,
        expected: issue.expected,
        received,
        path,
        message:
          received === 'undefined'
            ? 'Required'
            : `Expected ${issue.expected}, received ${received}`,
      };
    }
    case 'too_small':
      return {
        code,
        minimum: issue.minimum,
        type: 'string',
        inclusive: true,
        exact: false,
        message: `String must contain at least ${issue.minimum} character(s)`,
        path,
      };
    case 'too_big':
      return {
        code,
        maximum: issue.maximum,
        type: 'string',
        inclusive: true,
        exact: false,
        message: `String must contain at most ${issue.maximum} character(s)`,
        path,
      };
    case 'unrecognized_keys':
      return {
        code,
        keys: issue.keys,
        path,
        message: `Unrecognized key(s) in object: ${issue.keys.map((key) => `'${key}'`).join(', ')}`,
      };
    default:
      return { code, path, message: issue.message };
  }
};

export const handler: APIGatewayProxyHandler = async (
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> => {
  const inputParseResult = inputSchema.safeParse(event.body, {
    reportInput: true,
  });

  if (!inputParseResult.success) {
    return createApiResponse(
      422,
      inputParseResult.error.issues.map(formatInputIssue),
    );
  }

  if (!event.requestContext.authorizer) {
    return createApiResponse(401, 'Unauthorized');
  }

  const principalId = event.requestContext.authorizer.principalId;

  const task: TaskDatabase = {
    type: 'Task',
    id: randomUUID(),
    created: new Date().toISOString(),
    attributes: {
      description: inputParseResult.data.description,
    },
  };

  await itemRepository.addTask(principalId, task);

  return createApiResponse(201, {
    result: 'success',
    message: 'Task created successfully',
    data: task,
  });
};

export const addTask = middy(handler).use(defaultMiddlewares);

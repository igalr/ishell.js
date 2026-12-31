import { describe, it, expect, vi, afterEach } from 'vitest';
import { handleLambdaTrigger, setLambdaInvocationEndHook } from '../lambdaHandler.js';
import { APIInterface } from '../API.js';
import { ResponseJSON } from '../response.js';

const makeAPI = () =>
  new APIInterface({
    hello: { method: 'get', action: async () => new ResponseJSON({ msg: 'hi' }) },
  });

describe('handleLambdaTrigger', () => {
  it('returns 400 when no handler matches input', async () => {
    const result = await handleLambdaTrigger({}, makeAPI()) as { statusCode: number; body: string };
    expect(result.statusCode).toBe(400);
    expect(result.body).toBe('Input not recognized');
  });

  it('routes a Lambda URL GET request to the correct handler', async () => {
    const input = {
      requestContext: { http: { method: 'GET', path: '/hello' } },
      queryStringParameters: {},
      body: null,
      headers: {},
    };
    const result = await handleLambdaTrigger(input, makeAPI()) as { statusCode: number; body: string };
    expect(result.statusCode).toBe(200);
    // ResponseJSON serializes the content; handleLambdaTrigger must pass it through as is.
    expect(result.body).toBe('{"msg":"hi"}');
  });

  it('returns CORS headers for OPTIONS preflight', async () => {
    const input = {
      requestContext: { http: { method: 'OPTIONS', path: '/hello' } },
      queryStringParameters: {},
      body: null,
      headers: {
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'content-type',
      },
    };
    const result = await handleLambdaTrigger(input, makeAPI()) as {
      statusCode: number;
      headers: Record<string, string>;
    };
    expect(result.statusCode).toBe(200);
    expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  it('returns 404 JSON when NotFoundError thrown', async () => {
    const input = {
      requestContext: { http: { method: 'GET', path: '/missing' } },
      queryStringParameters: {},
      body: null,
      headers: {},
    };
    const result = await handleLambdaTrigger(input, makeAPI()) as { statusCode: number; body: string };
    expect(result.statusCode).toBe(404);
    expect(JSON.parse(result.body)).toMatchObject({ type: 'NotFoundError' });
  });
});

describe('setLambdaInvocationEndHook', () => {
  const input = { requestContext: { http: { method: 'GET', path: '/hello' } }, headers: {} };

  afterEach(() => {
    setLambdaInvocationEndHook(() => {});
    vi.restoreAllMocks();
  });

  it('waits for an async hook before returning the response', async () => {
    let finished = false;
    setLambdaInvocationEndHook(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      finished = true;
    });
    const result = await handleLambdaTrigger(input, makeAPI());
    expect(finished).toBe(true);
    expect(result.statusCode).toBe(200);
  });

  it.each([
    ['rejects', async () => { throw new Error('flush failed'); }],
    ['throws', () => { throw new Error('flush failed'); }],
  ])('keeps the response and logs when the hook %s', async (_name, hook) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    setLambdaInvocationEndHook(hook);
    const result = await handleLambdaTrigger(input, makeAPI());
    expect(result.statusCode).toBe(200);
    expect(result.body).toBe('{"msg":"hi"}');
    expect(log).toHaveBeenCalledWith('Lambda invocation end hook failed', expect.any(Error));
  });
});

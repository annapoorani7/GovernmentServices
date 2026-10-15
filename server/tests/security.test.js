import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import errorHandler from '../middleware/errorHandler.js';

import { getServerConfig, validateServerConfig } from '../config/env.js';
import { requireAdminWrite } from '../middleware/adminAuth.js';

const withEnv = async (updates, fn) => {
  const original = { ...process.env };

  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    await fn();
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in original)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, original);
  }
};

const loadFreshApp = async () => {
  const appModule = await import(`../app.js?test=${Date.now()}`);
  return appModule.default;
};

const callApi = async (app, path, init = {}) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, headers: response.headers, data };
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
};

test('empty CORS allowlist rejects browser origins but allows non-browser requests', { concurrency: false }, async () => {
  await withEnv({ CORS_ALLOWED_ORIGINS: '' }, async () => {
    const app = await loadFreshApp();
    const result = await callApi(app, '/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(result.status, 500);
    assert.equal(result.headers.get('access-control-allow-origin'), null);

    const normalResult = await callApi(app, '/api/health');
    assert.equal(normalResult.status, 503);
    assert.equal(normalResult.headers.get('access-control-allow-origin'), null);
  });
});

test('configured valid origins are normalized and allowed while invalid origins are rejected', { concurrency: false }, async () => {
  await withEnv({ CORS_ALLOWED_ORIGINS: ' https://app.example.com/, http://localhost:5173, not-a-valid-origin ' }, async () => {
    const config = getServerConfig();
    assert.deepEqual(config.allowedOrigins, ['https://app.example.com', 'http://localhost:5173']);

    const app = await loadFreshApp();
    const allowed = await callApi(app, '/api/health', { headers: { Origin: 'https://app.example.com' } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example.com');

    const blocked = await callApi(app, '/api/health', { headers: { Origin: 'https://malicious.example' } });
    assert.equal(blocked.status, 500);
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  });
});

test('production mode requires an explicit MongoDB URI', { concurrency: false }, async () => {
  await withEnv({ NODE_ENV: 'production', MONGO_URI: undefined, MONGODB_URI: undefined }, () => {
    assert.throws(() => validateServerConfig(), /MONGO_URI|MONGODB_URI/);
  });
});

test('local development keeps the localhost MongoDB default', { concurrency: false }, async () => {
  await withEnv({ NODE_ENV: 'development', MONGO_URI: undefined, MONGODB_URI: undefined }, () => {
    const config = getServerConfig();
    assert.equal(config.mongoUri, 'mongodb://127.0.0.1:27017/govservices');
  });
});

test('dotenv-loaded configuration is available before app initialization', { concurrency: false }, async () => {
  await withEnv({ NODE_ENV: 'development', MONGO_URI: 'mongodb://localhost:27017/devdb' }, async () => {
    dotenv.config();
    const config = getServerConfig();
    assert.equal(config.mongoUri, 'mongodb://localhost:27017/devdb');
  });
});

test('admin writes remain disabled by default', { concurrency: false }, async () => {
  await withEnv({ ADMIN_WRITE_ENABLED: undefined, ADMIN_API_KEY: undefined }, () => {
    const config = getServerConfig();
    assert.equal(config.adminWriteEnabled, false);
    assert.equal(config.adminApiKey, '');
  });
});

test('admin keys must be present, strong, and accepted only when enabled', { concurrency: false }, async () => {
  await withEnv({ ADMIN_WRITE_ENABLED: 'true', ADMIN_API_KEY: 'short' }, () => {
    assert.throws(() => validateServerConfig(), /ADMIN_API_KEY/i);
  });

  await withEnv({ ADMIN_WRITE_ENABLED: 'true', ADMIN_API_KEY: 'WrongKey' }, () => {
    assert.throws(() => validateServerConfig(), /ADMIN_API_KEY/i);
  });

  await withEnv({ ADMIN_WRITE_ENABLED: 'true', ADMIN_API_KEY: 'N8!xkL4@pR7qV2#sM9$eT6^wH3cU5dF7' }, () => {
    assert.doesNotThrow(() => validateServerConfig());
  });
});

test('requireAdminWrite rejects missing or incorrect admin keys and allows the correct value', { concurrency: false }, async () => {
  await withEnv({ ADMIN_WRITE_ENABLED: 'true', ADMIN_API_KEY: 'N8!xkL4@pR7qV2#sM9$eT6^wH3cU5dF7' }, () => {
    const next = (error) => {
      assert.ok(error);
      assert.equal(error.statusCode, 401);
    };

    requireAdminWrite({ get: () => 'wrong-key' }, {}, next);
    requireAdminWrite({ get: (header) => (header === 'x-admin-key' ? 'N8!xkL4@pR7qV2#sM9$eT6^wH3cU5dF7' : undefined) }, {}, (error) => {
      assert.equal(error, undefined);
    });
  });
});

test('graceful shutdown closes the server cleanly', { concurrency: false }, async () => {
  const { shutdownServer, startServer } = await import(`../server.js?shutdown=${Date.now()}`);

  await withEnv({ NODE_ENV: 'development', MONGO_URI: 'mongodb://127.0.0.1:27017/govservices' }, async () => {
    let closed = false;
    const fakeServer = {
      close(callback) {
        closed = true;
        callback();
      },
    };

    await startServer({
      dbConnector: async () => {},
      appInstance: {
        listen() {
          return fakeServer;
        },
      },
    });

    await shutdownServer('SIGTERM', fakeServer);
    assert.equal(closed, true);
  });
});

test('production error handler does not expose internal errors or submitted values', { concurrency: false }, async () => {
  await withEnv({ NODE_ENV: 'production' }, async () => {
    const invokeErrorHandler = async (error) => {
      let statusCode = 200;
      let payload;

      const res = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(body) {
          payload = body;
          return this;
        },
      };

      errorHandler(error, {}, res, () => {});
      return { statusCode, payload };
    };

    const internal = await invokeErrorHandler(
      Object.assign(new Error('MongoDB password leaked'), { statusCode: 500 })
    );
    assert.equal(internal.statusCode, 500);
    assert.equal(internal.payload.message, 'An unexpected server error occurred.');
    assert.equal(JSON.stringify(internal.payload).includes('MongoDB password leaked'), false);
    assert.equal('stack' in internal.payload, false);

    const cast = await invokeErrorHandler({
      name: 'CastError',
      message: 'Invalid ID: private-record-123',
      value: 'private-record-123',
    });
    assert.equal(cast.statusCode, 400);
    assert.equal(cast.payload.message, 'Invalid resource ID format.');
    assert.equal(JSON.stringify(cast.payload).includes('private-record-123'), false);

    const duplicate = await invokeErrorHandler({
      code: 11000,
      message: 'Duplicate key for private@example.com',
      keyValue: { email: 'private@example.com' },
    });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.payload.message, 'A record with this value already exists.');
    assert.equal(JSON.stringify(duplicate.payload).includes('private@example.com'), false);
  });
});

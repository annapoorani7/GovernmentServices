import test from "node:test";
import assert from "node:assert/strict";

const CONFIG_URL = "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline";
const ALLOWED_HOST = "translate.example.test";

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
  text: async () => "",
});

const configResponse = ({
  callbackUrl = `https://${ALLOWED_HOST}/inference`,
  headerName = "Authorization",
  headerValue = "provider-secret",
} = {}) => ({
  pipelineResponseConfig: [
    { taskType: "translation", config: [{ serviceId: "translation-service" }] },
  ],
  pipelineInferenceAPIEndPoint: {
    callbackUrl,
    inferenceApiKey: headerName === null && headerValue === null
      ? undefined
      : { name: headerName, value: headerValue },
  },
});

const translationResponse = {
  pipelineResponse: [
    { taskType: "translation", output: [{ target: "translated" }] },
  ],
};

async function withClient(options, callback) {
  const envKeys = [
    "BHASHINI_USER_ID",
    "BHASHINI_API_KEY",
    "BHASHINI_PIPELINE_ID",
    "BHASHINI_CALLBACK_HOSTS",
  ];
  const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  const calls = [];

  process.env.BHASHINI_USER_ID = "test-user";
  process.env.BHASHINI_API_KEY = "test-config-key";
  process.env.BHASHINI_PIPELINE_ID = "test-pipeline";
  if (options.hosts === undefined) delete process.env.BHASHINI_CALLBACK_HOSTS;
  else process.env.BHASHINI_CALLBACK_HOSTS = options.hosts;

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === CONFIG_URL) {
      return options.configStatus
        ? response(null, options.configStatus)
        : response(configResponse(options));
    }
    return options.inferenceStatus
      ? response(null, options.inferenceStatus)
      : response(translationResponse);
  };

  try {
    const client = await import(`../scripts/i18n/bhashiniClient.js?test=${Date.now()}-${Math.random()}`);
    await callback({ client, calls });
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of envKeys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
}

test("approved HTTPS callback exact-host match receives the validated auth header", async () => {
  await withClient(
    { hosts: ` ${ALLOWED_HOST.toUpperCase()} `, callbackUrl: `https://${ALLOWED_HOST.toUpperCase()}/infer` },
    async ({ client, calls }) => {
      assert.equal(client.isBhashiniConfigured(), true);
      assert.deepEqual(await client.translateText("hello", "en", "hi"), "translated");
      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, CONFIG_URL);
      assert.equal(calls[0].init.redirect, "error");
      assert.equal(calls[1].url, `https://${ALLOWED_HOST}/infer`);
      assert.equal(calls[1].init.redirect, "error");
      assert.equal(new Headers(calls[1].init.headers).get("authorization"), "provider-secret");
    },
  );
});

test("missing or malformed callback allowlists fail before making a request", async (t) => {
  for (const hosts of [undefined, "", "*.example.test", "https://translate.example.test"]) {
    await t.test(`rejects allowlist ${String(hosts)}`, async () => {
      await withClient({ hosts }, async ({ client, calls }) => {
        assert.equal(client.isBhashiniConfigured(), false);
        await assert.rejects(client.translateText("hello", "en", "hi"), /BHASHINI_CALLBACK_HOSTS/);
        assert.equal(calls.length, 0);
      });
    });
  }
});

test("non-HTTPS, unapproved, or malformed callback URLs are rejected before inference", async (t) => {
  const invalidUrls = [
    `http://${ALLOWED_HOST}/infer`,
    "https://attacker.example/infer",
    `https://sub.${ALLOWED_HOST}/infer`,
    `https://${ALLOWED_HOST}:8443/infer`,
    `https://user:pass@${ALLOWED_HOST}/infer`,
    "not a URL",
  ];

  for (const callbackUrl of invalidUrls) {
    await t.test(callbackUrl, async () => {
      await withClient({ hosts: ALLOWED_HOST, callbackUrl }, async ({ client, calls }) => {
        await assert.rejects(client.translateText("hello", "en", "hi"), /callback URL/i);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].init.redirect, "error");
      });
    });
  }
});

test("unsafe dynamic authentication header names and values are rejected", async (t) => {
  const invalidKeys = [
    ["Bad Name", "value"],
    ["X-Test\r\nInjected", "value"],
    ["Host", "value"],
    ["Content-Type", "value"],
    ["X-Test", "value\r\nInjected: yes"],
    ["X-Test", ""],
    [null, "value"],
    ["", ""],
  ];

  for (const [headerName, headerValue] of invalidKeys) {
    await t.test(headerName, async () => {
      await withClient(
        { hosts: ALLOWED_HOST, headerName, headerValue },
        async ({ client, calls }) => {
          await assert.rejects(client.translateText("hello", "en", "hi"), /inference API key header/i);
          assert.equal(calls.length, 1);
        },
      );
    });
  }
});

test("config and inference requests reject redirects", async (t) => {
  for (const phase of ["config", "inference"]) {
    await t.test(`${phase} redirect`, async () => {
      await withClient(
        {
          hosts: ALLOWED_HOST,
          ...(phase === "config" ? { configStatus: 302 } : { inferenceStatus: 302 }),
        },
        async ({ client, calls }) => {
          await assert.rejects(client.translateText("hello", "en", "hi"), /failed \(302\)/);
          assert.ok(calls.every(({ init }) => init.redirect === "error"));
          assert.equal(calls.length, phase === "config" ? 1 : 2);
        },
      );
    });
  }
});

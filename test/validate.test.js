'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const https = require('node:https');
const { test } = require('node:test');
const TencentCaptcha = require('..');

const config = {
    secretId: 'fixture-id', secretKey: 'fixture-key',
    appId: 17000123, appSecretKey: 'fixture-app'
};
const host = 'captcha.tencentcloudapi.com';
const local = '127.0.0.1';

async function listen(t, server) {
    server.listen(0, local);
    await once(server, 'listening');
    t.after(() => server.close());
    return server.address().port;
}

// Leave the SDK's request serialization and response handling in place.
// Only the final HTTPS request is redirected to a local HTTP fixture.
async function service(t, reply) {
    const requests = [];
    const port = await listen(t, http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const fields = Object.fromEntries(new URLSearchParams(body));
        requests.push(fields);
        reply(res, fields);
    }));
    t.mock.method(https, 'request', options => {
        assert.equal(options.hostname, host);
        assert.equal(options.method, 'POST');
        return http.request({ hostname: local, port, method: options.method, agent: false });
    });
    return requests;
}

test('validate maps each ticket, random string and IP to one signed request', async t => {
    const requests = await service(t, (res, fields) => {
        res.end(JSON.stringify({ Response: { CaptchaCode: 1, RequestId: fields.Ticket } }));
    });
    const captcha = new TencentCaptcha(config);
    const inputs = [['a+/&=', 'x %+#', '192.0.2.1'], ['b', 'y', '2001:db8::1']];
    const results = await Promise.all(inputs.map(args => captcha.validate(...args)));
    assert.deepEqual(results.map(r => [r.CaptchaCode, r.RequestId]), [[1, 'a+/&='], [1, 'b']]);
    assert.equal(requests.length, 2);
    for (const [ticket, randstr, ip] of inputs) {
        const request = requests.find(r => r.Ticket === ticket);
        assert.ok(request && request.Signature);
        assert.equal(request.Action, 'DescribeCaptchaResult');
        assert.equal(request.Version, '2019-07-22');
        assert.equal(request.CaptchaType, '9');
        assert.equal(request.Randstr, randstr);
        assert.equal(request.UserIp, ip);
        assert.equal(request.CaptchaAppId, String(config.appId));
        assert.equal(request.AppSecretKey, config.appSecretKey);
    }
});

for (const code of [8, 9, 21, 999, '1', true, undefined]) {
    const name = code === undefined ? 'maps a missing CaptchaCode to null'
        : 'preserves a non-success CaptchaCode of ' + JSON.stringify(code);
    test(name, async t => {
        const requests = await service(t, res => {
            res.end(JSON.stringify({ Response: { CaptchaCode: code } }));
        });
        const result = await new TencentCaptcha(config).validate('ticket', 'rand', '192.0.2.1');
        assert.equal(result.CaptchaCode, code ?? null);
        assert.notEqual(result.CaptchaCode, 1);
        assert.equal(requests.length, 1);
    });
}

function legacyError(error) {
    return typeof error === 'string' && error.startsWith('tencent-captcha catch exception: ');
}

for (const [name, reply] of [
    ['a service error even with a success code', res => res.end(JSON.stringify({
        Response: { CaptchaCode: 1, Error: { Code: 'InternalError', Message: 'service error' } }
    }))],
    ['HTTP 503', res => res.writeHead(503).end()],
    ['invalid JSON', res => res.end('invalid')],
    ['connection loss', res => res.destroy()]
]) {
    test('rejects ' + name + ' once with the 1.x string error', async t => {
        const requests = await service(t, reply);
        const captcha = new TencentCaptcha(config);
        await assert.rejects(captcha.validate('ticket', 'rand', '192.0.2.1'), legacyError);
        assert.equal(requests.length, 1);
    });
}

test('propagates a transport timeout without replaying the ticket', async t => {
    const transport = t.mock.method(https, 'request', () => {
        throw new Error('fixture timeout');
    });
    const captcha = new TencentCaptcha(config);
    await assert.rejects(captcha.validate('ticket', 'rand', '192.0.2.1'),
        err => legacyError(err) && err.includes('fixture timeout'));
    assert.equal(transport.mock.callCount(), 1);
});

test('a refused proxy CONNECT never falls back to direct delivery', { timeout: 5000 }, async t => {
    const targets = [];
    const proxy = http.createServer();
    proxy.on('connect', (req, socket) => {
        targets.push(req.url);
        socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    });
    const port = await listen(t, proxy);
    const previous = process.env.http_proxy;
    t.after(() => {
        if (previous === undefined) delete process.env.http_proxy;
        else process.env.http_proxy = previous;
    });
    process.env.http_proxy = 'http://' + local + ':' + port;
    const request = https.request;
    const attempts = t.mock.method(https, 'request', options => {
        // Refuse any outbound request that would bypass the test proxy.
        const route = options.agent?.proxy;
        if (route?.host !== local || route.port !== port) throw new Error('unexpected route');
        return request(options);
    });
    const captcha = new TencentCaptcha(config);
    await assert.rejects(captcha.validate('ticket', 'rand', '192.0.2.1'), legacyError);
    assert.deepEqual(targets, [host + ':443']);
    assert.equal(attempts.mock.callCount(), 1);
});

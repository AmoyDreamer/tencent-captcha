# tencent-captcha
Server-side Tencent Captcha verification using [tencentcloud-sdk-nodejs](https://github.com/TencentCloud/tencentcloud-sdk-nodejs) 3.x.

## Install
### Using npm
```bash
npm install tencent-captcha --save
```

## Usage

### Browser usage
This example uses the [Tencent Captcha 1.0 Web SDK](https://cloud.tencent.com/document/product/1110/36841). Use the same Captcha application ID on the server. A browser callback alone cannot authorize an operation.

#### Using TencentCaptcha JSSDK
```html
<script src="https://turing.captcha.qcloud.com/TCaptcha.js"></script>
```
#### Create the browser instance
```js
var T_Captcha = new TencentCaptcha('your_captcha_app_id', function(res) {
    if (!res || res.ret !== 0 || !res.ticket || !res.randstr) return;
    T_Captcha.destroy();
    // Send res.ticket and res.randstr with the request to your server.
});
```
#### Show the challenge
```js
T_Captcha.show();
```

### Node.js usage
Keep the API credentials and the application secret on the server. Read `secretId` and `secretKey` from [Tencent Cloud API credentials](https://console.cloud.tencent.com/cam/capi). Get the numeric `appId` and its corresponding secret string `appSecretKey` from the [Captcha console](https://console.cloud.tencent.com/captcha/graphical). The environment variable names below are examples.

```js
const TencentCaptcha = require('tencent-captcha');
const { isIP } = require('net');
const options = {
    secretId: process.env.TENCENTCLOUD_SECRET_ID,
    secretKey: process.env.TENCENTCLOUD_SECRET_KEY,
    appId: Number(process.env.CAPTCHA_APP_ID),
    appSecretKey: process.env.CAPTCHA_APP_SECRET_KEY
};
if (!/^[1-9]\d*$/.test(process.env.CAPTCHA_APP_ID) || !Number.isSafeInteger(options.appId) ||
    ![options.secretId, options.secretKey, options.appSecretKey].every(v => v && v.trim())) {
    throw new Error('Invalid captcha configuration');
}
const captcha = new TencentCaptcha(options);

async function verifyCaptcha(ticket, randstr, ip) {
    if (![ticket, randstr, ip].every(v => typeof v === 'string' && v.trim()) || !isIP(ip)) return false;
    const res = await captcha.validate(ticket, randstr, ip);
    return Boolean(res && res.CaptchaCode === 1);
}
```

In an async request handler, pass the ticket and random string unchanged. Derive the user's public IP from the connection or a trusted proxy. `isIP` only checks syntax. Continue only if `await verifyCaptcha(ticket, randstr, ip)` returns `true`. Catch rejections in the handler and stop the operation. A rejection can be a string. Keep raw errors, tickets and secrets out of client responses and logs. If the server reports an expired or reused ticket, or a request times out, obtain a new ticket and random string before trying again.

## Method
### Create a server instance
`new TencentCaptcha(options)` takes a server configuration object with four required fields.

- `secretId`, `secretKey` — Tencent Cloud API credentials (strings).
- `appId` — Captcha application ID. Use a positive integer. The wrapper passes the supplied value to the SDK without converting it.
- `appSecretKey` — Captcha application secret (string).

### Verify the ticket
`captcha.validate(ticket, randstr, ip)` takes three required strings. The example above checks configuration and input in the application. The package does not enforce those checks.

The Promise resolves with the [verification result](https://cloud.tencent.com/document/api/1110/36926), including business rejections. Only the numeric `CaptchaCode === 1` means success.

## License
tencent-captcha is [MIT licensed](https://github.com/AmoyDreamer/tencent-captcha/blob/master/LICENSE).

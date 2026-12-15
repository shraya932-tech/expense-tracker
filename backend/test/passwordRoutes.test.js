const assert = require('node:assert/strict');
const test = require('node:test');
const { app } = require('../server');

test('forgot-password route validates input and serves the local Axios browser bundle', async () => {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    for (const body of [{}, { email: 'invalid' }]) {
      const response = await fetch(`${baseUrl}/password/forgotpassword`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).success, false);
    }

    const axiosResponse = await fetch(`${baseUrl}/vendor/axios.min.js`);
    assert.equal(axiosResponse.status, 200);
    assert.match(axiosResponse.headers.get('content-type'), /javascript/);
    assert.match(await axiosResponse.text(), /axios/i);

    const resetPageResponse = await fetch(`${baseUrl}/password/resetpassword/${'018f47a0-7b6c-4c8f-8f20-8dbcf01751b1'}`);
    assert.equal(resetPageResponse.status, 200);
    assert.match(await resetPageResponse.text(), /resetPasswordForm/);

    const resetScriptResponse = await fetch(`${baseUrl}/reset-password.js`);
    assert.equal(resetScriptResponse.status, 200);
    assert.match(await resetScriptResponse.text(), /resetpassword/);

    const invalidLinkResponse = await fetch(`${baseUrl}/password/resetpassword/not-a-uuid/validate`);
    assert.equal(invalidLinkResponse.status, 400);
    assert.equal((await invalidLinkResponse.json()).success, false);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

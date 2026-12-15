const { Cashfree, CFEnvironment } = require('cashfree-pg');

function getCashfreeClient() {
  const appId = process.env.CASHFREE_APP_ID;
  const secretKey = process.env.CASHFREE_SECRET_KEY;
  if (!appId || !secretKey) {
    throw new Error('Cashfree TEST credentials are not configured.');
  }
  return new Cashfree(CFEnvironment.SANDBOX, appId, secretKey);
}

module.exports = { getCashfreeClient };

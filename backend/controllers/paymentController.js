const { randomUUID } = require('node:crypto');
const pool = require('../db');
const { withTransaction } = require('../databaseTransaction');
const cashfreeClient = require('../cashfreeClient');

const failedPaymentStatuses = new Set(['FAILED', 'USER_DROPPED', 'CANCELLED', 'VOID']);
const pendingPaymentStatuses = new Set(['PENDING', 'NOT_ATTEMPTED', 'INITIATED']);
const maximumAmount = 99999999.99;

function getConfiguredAmount() {
  const amountText = process.env.PREMIUM_AMOUNT;
  if (
    typeof amountText !== 'string' ||
    !/^\d+(?:\.\d{1,2})?$/.test(amountText.trim()) ||
    !Number.isFinite(Number(amountText)) ||
    Number(amountText) <= 0 ||
    Number(amountText) > maximumAmount
  ) {
    return null;
  }
  return Number(amountText).toFixed(2);
}

function isCashfreeConfigured() {
  return Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
}

function sendServerError(response, operation, error) {
  console.error(`${operation} failed:`, error.message);
  return response.status(500).json({ message: 'Internal server error' });
}

async function createPremiumOrder(request, response) {
  const amount = getConfiguredAmount();
  if (!amount || !isCashfreeConfigured()) {
    return response.status(503).json({
      message: 'Premium payments are not configured. Set PREMIUM_AMOUNT and Cashfree TEST credentials in .env.'
    });
  }

  if (request.user.isPremium) {
    return response.status(409).json({ message: 'Premium membership is already active.' });
  }

  const orderId = `pr_${randomUUID().replace(/-/g, '')}`;
  try {
    const [insertResult] = await withTransaction(pool, (connection) => connection.execute(
      'INSERT INTO orders (order_id, user_id, amount, status) VALUES (?, ?, ?, ?)',
      [orderId, request.user.userId, amount, 'PENDING']
    ));
    if (insertResult.affectedRows !== 1) {
      return response.status(500).json({ message: 'Internal server error' });
    }

    const baseUrl = (process.env.APP_BASE_URL || `http://localhost:${Number(process.env.PORT) || 5000}`)
      .replace(/\/+$/, '');
    const cashfree = cashfreeClient.getCashfreeClient();
    let orderResponse;
    try {
      orderResponse = await cashfree.PGCreateOrder({
        order_id: orderId,
        order_amount: Number(amount),
        order_currency: 'INR',
        customer_details: {
          customer_id: `user_${request.user.userId}`,
          customer_name: request.user.name,
          customer_email: request.user.email,
          customer_phone: '9999999999'
        },
        order_meta: {
          return_url: `${baseUrl}/dashboard.html?cashfree_return=1&order_id={order_id}`
        },
        order_note: 'Ledgerly premium membership'
      });
    } catch (error) {
      await withTransaction(pool, (connection) => connection.execute(
        'UPDATE orders SET status = ? WHERE order_id = ? AND user_id = ? AND status = ?',
        ['FAILED', orderId, request.user.userId, 'PENDING']
      ));
      console.error('Cashfree order creation failed:', error.message);
      return response.status(502).json({ message: 'Unable to start the payment. Please try again.' });
    }

    const paymentSessionId = orderResponse?.data?.payment_session_id;
    if (typeof paymentSessionId !== 'string' || !paymentSessionId) {
      await withTransaction(pool, (connection) => connection.execute(
        'UPDATE orders SET status = ? WHERE order_id = ? AND user_id = ? AND status = ?',
        ['FAILED', orderId, request.user.userId, 'PENDING']
      ));
      return response.status(502).json({ message: 'Cashfree did not return a payment session.' });
    }

    await withTransaction(pool, (connection) => connection.execute(
      'UPDATE orders SET payment_session_id = ? WHERE order_id = ? AND user_id = ?',
      [paymentSessionId, orderId, request.user.userId]
    ));
    return response.status(201).json({
      message: 'Payment order created',
      orderId,
      paymentSessionId,
      amount,
      currency: 'INR',
      environment: 'sandbox'
    });
  } catch (error) {
    return sendServerError(response, 'Creating premium order', error);
  }
}

async function updateOrderOutcome(order, request, response, payments) {
  const matchingPayments = payments.filter((payment) => payment.order_id === order.order_id);
  const successfulPayment = matchingPayments.find((payment) => payment.payment_status === 'SUCCESS');
  if (successfulPayment) {
    const paidAmount = Number(successfulPayment.payment_amount ?? successfulPayment.order_amount);
    if (
      !Number.isFinite(paidAmount) ||
      paidAmount.toFixed(2) !== Number(order.amount).toFixed(2) ||
      successfulPayment.payment_currency !== 'INR'
    ) {
      return response.status(409).json({ message: 'Payment details do not match this order.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [lockedOrders] = await connection.execute(
        'SELECT status FROM orders WHERE order_id = ? AND user_id = ? FOR UPDATE',
        [order.order_id, request.user.userId]
      );
      if (lockedOrders.length === 0) {
        await connection.rollback();
        return response.status(404).json({ message: 'Payment order not found.' });
      }

      if (lockedOrders[0].status !== 'SUCCESSFUL') {
        await connection.execute(
          'UPDATE orders SET status = ?, cashfree_payment_id = ? WHERE order_id = ? AND user_id = ?',
          ['SUCCESSFUL', String(successfulPayment.cf_payment_id), order.order_id, request.user.userId]
        );
        await connection.execute(
          'UPDATE users SET is_premium = TRUE WHERE id = ?',
          [request.user.userId]
        );
      }
      await connection.commit();
      return response.status(200).json({
        status: 'SUCCESSFUL',
        isPremium: true,
        message: 'Transaction Successful! Welcome to Premium Membership.'
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  const statuses = matchingPayments.map((payment) => payment.payment_status);
  const hasPendingPayment = statuses.some((status) => pendingPaymentStatuses.has(status));
  const allPaymentsFailed = statuses.length > 0 &&
    statuses.every((status) => failedPaymentStatuses.has(status));
  const cancelledWithoutPayment = statuses.length === 0 && request.body?.cancelled === true;

  if (hasPendingPayment || (!allPaymentsFailed && !cancelledWithoutPayment)) {
    return response.status(200).json({
      status: 'PENDING',
      isPremium: false,
      message: 'Payment is still pending. You can check again shortly.'
    });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [lockedOrders] = await connection.execute(
      'SELECT status FROM orders WHERE order_id = ? AND user_id = ? FOR UPDATE',
      [order.order_id, request.user.userId]
    );
    if (lockedOrders.length === 0) {
      await connection.rollback();
      return response.status(404).json({ message: 'Payment order not found.' });
    }
    if (lockedOrders[0].status === 'SUCCESSFUL') {
      await connection.commit();
      return response.status(200).json({
        status: 'SUCCESSFUL',
        isPremium: true,
        message: 'Transaction Successful! Welcome to Premium Membership.'
      });
    }
    await connection.execute(
      'UPDATE orders SET status = ? WHERE order_id = ? AND user_id = ? AND status <> ?',
      ['FAILED', order.order_id, request.user.userId, 'SUCCESSFUL']
    );
    await connection.commit();
    return response.status(200).json({
      status: 'FAILED',
      isPremium: false,
      message: 'TRANSACTION FAILED.'
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function verifyPremiumOrder(request, response) {
  const orderId = request.params.orderId;
  if (typeof orderId !== 'string' || !/^pr_[a-f0-9]{32}$/.test(orderId)) {
    return response.status(400).json({ message: 'Invalid payment order ID.' });
  }
  if (!isCashfreeConfigured()) {
    return response.status(503).json({ message: 'Cashfree TEST credentials are not configured.' });
  }

  try {
    const [orders] = await pool.execute(
      'SELECT order_id, amount, status FROM orders WHERE order_id = ? AND user_id = ? LIMIT 1',
      [orderId, request.user.userId]
    );
    if (orders.length === 0) {
      return response.status(404).json({ message: 'Payment order not found.' });
    }
    const order = orders[0];
    if (order.status === 'SUCCESSFUL') {
      return response.status(200).json({
        status: 'SUCCESSFUL',
        isPremium: true,
        message: 'Transaction Successful! Welcome to Premium Membership.'
      });
    }

    const cashfree = cashfreeClient.getCashfreeClient();
    const paymentResponse = await cashfree.PGOrderFetchPayments(orderId);
    if (!Array.isArray(paymentResponse?.data)) {
      return response.status(502).json({ message: 'Cashfree returned an invalid payment status.' });
    }
    return await updateOrderOutcome(order, request, response, paymentResponse.data);
  } catch (error) {
    return sendServerError(response, 'Verifying premium payment', error);
  }
}

module.exports = { createPremiumOrder, verifyPremiumOrder, getConfiguredAmount };

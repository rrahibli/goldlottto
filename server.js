require('dotenv').config();
const express = require('express');
const cors = require('cors');
const paypal = require('@paypal/checkout-server-sdk');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 4242;

// PayPal credentials from environment variables
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID || '';
const PAYPAL_CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET || '';
const PAYPAL_MODE = (process.env.PAYPAL_MODE || 'sandbox').toLowerCase(); // "sandbox" or "live"

if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
  console.warn('Warning: PAYPAL_CLIENT_ID or PAYPAL_CLIENT_SECRET not set.');
}

// PayPal environment setup
const environment = PAYPAL_MODE === 'live'
  ? new paypal.core.LiveEnvironment(PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET)
  : new paypal.core.SandboxEnvironment(PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET);

const client = new paypal.core.PayPalHttpClient(environment);

app.use(cors({
  origin: 'https://your-frontend-domain.com', // Replace with your frontend domain
  methods: ['GET', 'POST'],
  credentials: true // Include credentials if needed
}));
app.use(express.json());

// Ticket prices in AZN
const ticketPrices = {
  "Bürünc - ₼2": 2,
  "Gümüş - ₼4": 4,
  "Qızıl - ₼6": 6
};

// Helper: generate 8 random lottery codes
function generateCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    codes.push(Math.random().toString(36).substring(2, 10).toUpperCase());
  }
  return codes;
}

// Endpoint: Create PayPal order
app.post('/buy', async (req, res) => {
  try {
    const { name, email, ticket } = req.body || {};
    if (!name || !email || !ticket) {
      return res.status(400).json({ success: false, message: 'Missing fields' });
    }

    const price = ticketPrices[ticket];
    if (!price) {
      return res.status(400).json({ success: false, message: 'Invalid ticket' });
    }

    // Convert AZN to USD (use CONVERSION_RATE env or default 0.59)
    const conversionRate = Number(process.env.CONVERSION_RATE) || 0.59;
    const usdPrice = (price * conversionRate).toFixed(2);

    // Create PayPal order
    const request = new paypal.orders.OrdersCreateRequest();
    request.prefer('return=representation');
    request.requestBody({
      intent: 'CAPTURE',
      purchase_units: [{
        amount: {
          currency_code: 'USD',
          value: usdPrice
        },
        description: `GOLD LOTO - ${ticket}`
      }],
      application_context: {
        return_url: process.env.PAYPAL_RETURN_URL || 'https://your-frontend.com/success',
        cancel_url: process.env.PAYPAL_CANCEL_URL || 'https://your-frontend.com/cancel'
      }
    });

    const order = await client.execute(request);

    // Find approval URL (more robust detection)
    let approvalLink = null;
    if (order && order.result) {
      const links = Array.isArray(order.result.links) ? order.result.links : [];
      approvalLink = links.find(l => l && (l.rel === 'approve' || l.rel === 'approval_url'))
        || links.find(l => l && typeof l.rel === 'string' && l.rel.includes('approve'))
        || null;
    }

    if (!approvalLink || !approvalLink.href) {
      console.error('PayPal order created but approval link not found', order && order.result ? order.result : order);
      return res.status(500).json({ success: false, message: 'Payment creation failed' });
    }

    const approvalUrl = approvalLink.href;
    const codes = generateCodes();

    return res.json({ success: true, approval_url: approvalUrl, codes });
  } catch (err) {
    // Improved error logging
    try {
      console.error('Error creating PayPal order:', err && err.message ? err.message : err);
      if (err && err.statusCode) console.error('Status code:', err.statusCode);
      if (err && err.headers) console.error('Headers:', err.headers);
      if (err && err.result) console.error('Result:', JSON.stringify(err.result));
    } catch (logErr) {
      console.error('Error while logging error:', logErr);
    }
    return res.status(500).json({ success: false, message: 'Payment creation failed' });
  }
});

// Health check endpoint
app.get('/', (req, res) => res.send('GOLD LOTO backend is running'));

// Start the server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT} (mode: ${PAYPAL_MODE})`);
});
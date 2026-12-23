// Forwards the site forms to the panel. The token stays on this server: never pass it
// to `env` or `publicRuntimeConfig` of nuxt.config.js, both reach the browser.
const PANEL_ENDPOINTS = {
  '/city': '/api/voron_black_mail_city',
  '/connect': '/api/voron_black_mail',
  '/contact': '/api/voron_black_contact_mail',
  '/booking': '/api/voron_black_booking',
}
const MAX_BODY_BYTES = 32 * 1024
const PANEL_TIMEOUT_MS = 15000

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendFailure(res, status) {
  sendJson(res, status, JSON.stringify({ result: false, success: false }))
}

// Resolves to null when the body is over the limit.
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function isJsonObject(text) {
  try {
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch (error) {
    return false
  }
}

async function postToPanel(endpoint, body, visitorIp) {
  const panelUrl = process.env.PANEL_URL || 'https://i.voron.io'
  const response = await fetch(panelUrl + endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-TOKEN': process.env.SITE_FORMS_TOKEN,
      'X-Client-IP': visitorIp,
    },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(PANEL_TIMEOUT_MS),
  })
  return { isAccepted: response.ok, status: response.status, body: await response.text() }
}

export default async function (req, res) {
  const formPath = req.url.split('?')[0].replace(/\/$/, '')
  const endpoint = Object.hasOwn(PANEL_ENDPOINTS, formPath) ? PANEL_ENDPOINTS[formPath] : null
  if (!endpoint) {
    return sendFailure(res, 404)
  }
  if (req.method !== 'POST') {
    return sendFailure(res, 405)
  }
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    return sendFailure(res, 415)
  }

  try {
    const body = await readBody(req)
    if (body === null) {
      res.setHeader('Connection', 'close')
      return sendFailure(res, 413)
    }
    if (!isJsonObject(body)) {
      return sendFailure(res, 400)
    }
    if (!process.env.SITE_FORMS_TOKEN) {
      throw new Error('SITE_FORMS_TOKEN is not set')
    }

    // nginx sets x-real-ip; without nginx (a local container) the socket address is the visitor.
    const visitorIp = req.headers['x-real-ip'] || req.socket.remoteAddress || ''
    const panelResponse = await postToPanel(endpoint, body, visitorIp)
    if (panelResponse.isAccepted) {
      return sendJson(res, panelResponse.status, panelResponse.body)
    }
    console.error(`form ${formPath}: the panel answered ${panelResponse.status}`)
  } catch (error) {
    console.error(`form ${formPath}: ${error.message}`)
  }
  // 200 on purpose: most form pages have no catch and show the error by `result` / `success`.
  sendFailure(res, 200)
}

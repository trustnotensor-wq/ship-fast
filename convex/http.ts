import { httpRouter } from 'convex/server'

import { loadHttp, storeHttp } from './preview_documents'

/**
 * HTTP actions (`https://<deployment>.convex.site/...`), for server-to-server
 * transfers where one request beats several function calls.
 */
const http = httpRouter()

// Durable preview documents: one round trip per store / load from the app.
http.route({ path: '/preview-documents', method: 'POST', handler: storeHttp })
http.route({ path: '/preview-documents', method: 'GET', handler: loadHttp })

export default http
